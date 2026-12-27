package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/customerattachments"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/customercalendar"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/customercontracts"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/customerdocuments"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/customeridentity"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/customerselfexport"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/customersession"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/documentaccess"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/health"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/notificationactions"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/operatorattachments"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/operatorfinance"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/operatorfunctiondocuments"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/operatoridentitydocuments"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/operatorstoredocuments"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/operatorstoreterms"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/reportpresets"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/storage"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/storeapi"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/storeinsights"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stderr, nil))
	if err := run(logger); err != nil {
		logger.Error("backend stopped", "error", err)
		os.Exit(1)
	}
}

func run(logger *slog.Logger) error {
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		return errors.New("DATABASE_URL is required")
	}

	startupCtx, cancelStartup := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelStartup()

	db, err := pgxpool.New(startupCtx, databaseURL)
	if err != nil {
		return errors.New("could not configure PostgreSQL pool")
	}
	defer db.Close()

	if err := db.Ping(startupCtx); err != nil {
		return errors.New("could not connect to PostgreSQL")
	}

	storeAPIDB, err := loadStoreAPIPool(startupCtx)
	if err != nil {
		return err
	}
	if storeAPIDB != nil {
		defer storeAPIDB.Close()
	}

	address := os.Getenv("LISTEN_ADDR")
	if address == "" {
		address = ":8080"
	}

	verifier, err := loadAuthVerifier(startupCtx)
	if err != nil {
		return err
	}
	storageClient, err := loadStorageClient()
	if err != nil {
		return err
	}
	contractAuditor, err := loadCustomerContractAuditor()
	if err != nil {
		return err
	}
	attachmentAccess, err := loadCustomerAttachmentAccess()
	if err != nil {
		return err
	}
	identityAccess, err := loadCustomerIdentityAccess()
	if err != nil {
		return err
	}
	attachmentRegistrar, err := loadCustomerAttachmentRegistrar()
	if err != nil {
		return err
	}
	router := newRouter(db, storeAPIDB, verifier, storageClient, contractAuditor, attachmentAccess, attachmentRegistrar, identityAccess)

	server := &http.Server{
		Addr:              address,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	serverErrors := make(chan error, 1)
	go func() {
		logger.Info("backend listening", "address", address)
		serverErrors <- server.ListenAndServe()
	}()

	shutdownCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	select {
	case err := <-serverErrors:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-shutdownCtx.Done():
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(ctx); err != nil {
			return err
		}
		return nil
	}
}

func loadStoreAPIPool(ctx context.Context) (*pgxpool.Pool, error) {
	databaseURL := strings.TrimSpace(os.Getenv("STORE_API_DATABASE_URL"))
	if databaseURL == "" {
		return nil, nil
	}
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return nil, errors.New("could not configure store API PostgreSQL pool")
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, errors.New("could not connect to store API PostgreSQL")
	}
	return pool, nil
}

func newRouter(db, storeAPIDB *pgxpool.Pool, verifier *auth.Verifier, storageClient *storage.Supabase, contractAuditor customercontracts.Auditor, attachmentAccess customerattachments.Access, attachmentRegistrar customerattachments.Registrar, identityAccess customeridentity.Access) *chi.Mux {
	router := chi.NewRouter()
	router.Use(middleware.RequestID)
	router.Use(middleware.Recoverer)
	router.Use(middleware.Timeout(30 * time.Second))
	if verifier != nil {
		insights := storeinsights.NewHandler(db)
		router.With(auth.RequireUser(verifier)).Get("/api/loja/home-insights", insights.Get)
		finance := operatorfinance.NewHandler(db)
		router.With(auth.RequireUser(verifier)).Get("/api/operador/financeiro/resumo", finance.Get)
		router.With(auth.RequireUser(verifier)).Get("/api/operador/financeiro/recebimentos", finance.Receivables)
		var attachmentStorage operatorattachments.Storage
		if storageClient != nil {
			attachmentStorage = storageClient
		}
		attachments := operatorattachments.NewHandler(db, attachmentStorage)
		router.With(auth.RequireUserWithFailure(verifier, operatorattachments.WriteAccessDenied)).Get("/api/operador/anexo/{id}", attachments.Get)
		router.With(auth.RequireUserWithFailure(verifier, operatorattachments.WriteAccessDenied)).Post("/api/operador/atendimentos/anexo", attachments.PostUpload)
		storeDocuments := operatorstoredocuments.NewHandler(operatorstoredocuments.NewPostgreSQLStore(db), storageClient)
		router.With(auth.RequireUserWithFailure(verifier, operatorattachments.WriteAccessDenied)).Get("/api/operador/cadastros/{id}/cartao-cnpj", storeDocuments.Get)
		storeTerms := operatorstoreterms.NewHandler(operatorstoreterms.NewPostgreSQLStore(db), storageClient)
		router.With(auth.RequireUserWithFailure(verifier, operatorattachments.WriteAccessDenied)).Get("/api/operador/lojas/poderes/{id}", storeTerms.Get)
		functionDocuments := operatorfunctiondocuments.NewHandler(operatorfunctiondocuments.NewPostgreSQLStore(db), storageClient)
		router.With(auth.RequireUserWithFailure(verifier, operatorattachments.WriteAccessDenied)).Get("/api/operador/auditoria/documento/{id}", functionDocuments.Get)
		identityDocuments := operatoridentitydocuments.NewHandler(operatoridentitydocuments.NewPostgreSQLStore(db), storageClient)
		router.With(auth.RequireUserWithFailure(verifier, operatorattachments.WriteAccessDenied)).Get("/api/operador/identidade/{id}/{artifact}", identityDocuments.Get)
		documents := documentaccess.NewHandler(documentaccess.NewPostgreSQLStore(db), storageClient)
		router.With(auth.RequireUserWithFailure(verifier, operatorattachments.WriteAccessDenied)).Get("/api/documentos/{id}", documents.Get)
		notifications := notificationactions.NewHandler(notificationactions.NewPostgreSQLStore(db))
		router.With(auth.RequireUser(verifier)).Post("/api/actions/notifications/read-all", notifications.Post)
		router.With(auth.RequireUser(verifier)).Post("/api/actions/notifications/manage-selection", notifications.ManageSelected)
		reportPresets := reportpresets.NewHandler(reportpresets.NewPostgreSQLStore(db))
		router.With(auth.RequireUser(verifier)).Post("/api/actions/operator/report-presets", reportPresets.Post)
	}
	calendar := customercalendar.NewHandler(db, os.Getenv("STORE_HOST"))
	router.Get("/api/cliente/calendario", calendar.Get)
	customerData := customerselfexport.NewHandler(db)
	router.Get("/api/cliente/meus-dados", customerData.Get)
	customerSession := customersession.NewHandler(db)
	router.Post("/api/cliente/sair", customerSession.Logout)
	activity := customersession.NewActivityHandler(customersession.NewPostgreSQLActivityStore(db))
	router.Post("/api/actions/customer/manage-activity", activity.Post)
	activityFeed := customersession.NewActivityFeedHandler(customersession.NewPostgreSQLActivityFeedStore(db))
	router.Post("/api/actions/customer/activity-feed", activityFeed.Post)
	revokeCustomerSession := customersession.NewRevokeSessionHandler(customersession.NewPostgreSQLSessionRevoker(db))
	router.Post("/api/actions/customer/revoke-session", revokeCustomerSession.Post)
	sessionList := customersession.NewSessionListHandler(customersession.NewPostgreSQLSessionListStore(db))
	router.Post("/api/actions/customer/session-list", sessionList.Post)
	documents := customerdocuments.NewHandler(db)
	router.Get("/api/cliente/documento", documents.Get)
	contracts := customercontracts.NewHandler(customercontracts.NewPostgreSQLStore(db), contractAuditor, storageClient)
	router.Get("/api/cliente/contrato/{saleId}", contracts.Get)
	attachments := customerattachments.NewHandler(attachmentAccess, storageClient)
	router.Get("/api/cliente/anexo/{id}", attachments.Get)
	router.Get("/api/cliente/aceite/identidade", customeridentity.NewHandler(identityAccess).Get)
	var customerUploadStorage customerattachments.UploadStorage
	if storageClient != nil {
		customerUploadStorage = storageClient
	}
	router.Post("/api/cliente/anexo", customerattachments.NewUploadHandler(attachmentRegistrar, customerUploadStorage).Post)
	baseURL := strings.TrimSpace(os.Getenv("SUPABASE_URL"))
	if baseURL == "" {
		baseURL = strings.TrimSpace(os.Getenv("NEXT_PUBLIC_SUPABASE_URL"))
	}
	storeAPI := storeapi.NewHandler(storeapi.NewPostgreSQLStoreAPI(storeAPIDB), storeapi.Config{
		SupabaseURL: baseURL, SecretKey: os.Getenv("SUPABASE_SECRET_KEY"), Environment: os.Getenv("STORE_API_ENVIRONMENT"),
		AppURL: os.Getenv("APP_URL"), StoreHost: os.Getenv("STORE_HOST"), StoreHostAliases: os.Getenv("STORE_HOST_ALIASES"),
	})
	router.Get("/api/v1/catalogo", storeAPI.Catalog)
	router.Get("/api/v1/produtos", storeAPI.Product)
	router.Get("/api/v1/clientes/{cpf}", func(w http.ResponseWriter, request *http.Request) {
		storeAPI.Lookup(w, request, "clientes", chi.URLParam(request, "cpf"))
	})
	router.Get("/api/v1/solicitacoes/{protocolo}", func(w http.ResponseWriter, request *http.Request) {
		storeAPI.Lookup(w, request, "solicitacoes", chi.URLParam(request, "protocolo"))
	})
	router.Post("/api/v1/produtos", storeAPI.ImportProducts)
	router.Post("/api/v1/clientes", storeAPI.ImportCustomers)
	for _, resource := range []string{"vendas", "antecipacoes", "clientes", "parcelas"} {
		resource := resource
		router.Get("/api/v1/"+resource, func(w http.ResponseWriter, request *http.Request) {
			storeAPI.List(w, request, resource)
		})
	}
	router.Mount("/", health.Routes(db))
	return router
}

func loadCustomerIdentityAccess() (customeridentity.Access, error) {
	baseURL := strings.TrimSpace(os.Getenv("SUPABASE_URL"))
	if baseURL == "" {
		baseURL = strings.TrimSpace(os.Getenv("NEXT_PUBLIC_SUPABASE_URL"))
	}
	serviceKey := os.Getenv("SUPABASE_SECRET_KEY")
	if baseURL == "" || strings.TrimSpace(serviceKey) == "" {
		return nil, nil
	}
	access, err := customeridentity.NewRESTAccess(baseURL, serviceKey, nil)
	if err != nil {
		return nil, errors.New("could not configure customer identity status")
	}
	return access, nil
}

func loadCustomerContractAuditor() (customercontracts.Auditor, error) {
	baseURL := strings.TrimSpace(os.Getenv("SUPABASE_URL"))
	if baseURL == "" {
		baseURL = strings.TrimSpace(os.Getenv("NEXT_PUBLIC_SUPABASE_URL"))
	}
	serviceKey := os.Getenv("SUPABASE_SECRET_KEY")
	if baseURL == "" || strings.TrimSpace(serviceKey) == "" {
		return nil, nil
	}
	auditor, err := customercontracts.NewRESTAuditor(baseURL, serviceKey, nil)
	if err != nil {
		return nil, errors.New("could not configure customer contract audit")
	}
	return auditor, nil
}

func loadCustomerAttachmentAccess() (customerattachments.Access, error) {
	baseURL := strings.TrimSpace(os.Getenv("SUPABASE_URL"))
	if baseURL == "" {
		baseURL = strings.TrimSpace(os.Getenv("NEXT_PUBLIC_SUPABASE_URL"))
	}
	serviceKey := os.Getenv("SUPABASE_SECRET_KEY")
	if baseURL == "" || strings.TrimSpace(serviceKey) == "" {
		return nil, nil
	}
	access, err := customerattachments.NewRESTAccess(baseURL, serviceKey, nil)
	if err != nil {
		return nil, errors.New("could not configure customer attachment access")
	}
	return access, nil
}

func loadCustomerAttachmentRegistrar() (customerattachments.Registrar, error) {
	baseURL := strings.TrimSpace(os.Getenv("SUPABASE_URL"))
	if baseURL == "" {
		baseURL = strings.TrimSpace(os.Getenv("NEXT_PUBLIC_SUPABASE_URL"))
	}
	serviceKey := os.Getenv("SUPABASE_SECRET_KEY")
	if baseURL == "" || strings.TrimSpace(serviceKey) == "" {
		return nil, nil
	}
	registrar, err := customerattachments.NewRESTRegistrar(baseURL, serviceKey, nil)
	if err != nil {
		return nil, errors.New("could not configure customer attachment registration")
	}
	return registrar, nil
}

func loadStorageClient() (*storage.Supabase, error) {
	baseURL := strings.TrimSpace(os.Getenv("SUPABASE_URL"))
	if baseURL == "" {
		baseURL = os.Getenv("NEXT_PUBLIC_SUPABASE_URL")
	}
	serviceKey := os.Getenv("SUPABASE_SECRET_KEY")
	if strings.TrimSpace(baseURL) == "" || strings.TrimSpace(serviceKey) == "" {
		return nil, nil
	}
	client, err := storage.NewSupabase(baseURL, serviceKey, nil)
	if err != nil {
		return nil, errors.New("could not configure private attachment storage")
	}
	return client, nil
}

func loadAuthVerifier(ctx context.Context) (*auth.Verifier, error) {
	mode := strings.TrimSpace(os.Getenv("SUPABASE_JWT_MODE"))
	if mode == "" {
		return nil, nil
	}
	algorithms := strings.FieldsFunc(os.Getenv("SUPABASE_JWT_ALGORITHMS"), func(r rune) bool { return r == ',' })
	for i := range algorithms {
		algorithms[i] = strings.TrimSpace(algorithms[i])
	}
	config := auth.Config{
		Mode:       mode,
		JWKSURL:    os.Getenv("SUPABASE_JWKS_URL"),
		Issuer:     os.Getenv("SUPABASE_JWT_ISSUER"),
		Audience:   os.Getenv("SUPABASE_JWT_AUDIENCE"),
		Algorithms: algorithms,
	}
	verifier, err := auth.NewSupabaseVerifier(ctx, config, os.Getenv("SUPABASE_JWT_SECRET"))
	if err != nil {
		return nil, errors.New("could not configure Supabase JWT verification")
	}
	return verifier, nil
}
