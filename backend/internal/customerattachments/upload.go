package customerattachments

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

const (
	maxCustomerAttachmentBytes = 10 * 1024 * 1024
	maxCustomerUploadBodyBytes = maxCustomerAttachmentBytes + 64*1024
)

var customerUploadTokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

type UploadStorage interface {
	Upload(context.Context, string, string, io.Reader) error
	Remove(context.Context, string) error
}

type Registrar interface {
	Register(context.Context, string, string, string, string, string, int) (string, error)
	Registered(context.Context, string) (bool, error)
}

type UploadHandler struct {
	registrar Registrar
	storage   UploadStorage
}

func NewUploadHandler(registrar Registrar, uploader UploadStorage) *UploadHandler {
	return &UploadHandler{registrar: registrar, storage: uploader}
}

func (h *UploadHandler) Post(w http.ResponseWriter, request *http.Request) {
	token := strings.TrimSpace(strings.TrimPrefix(request.Header.Get("Authorization"), "Bearer "))
	if !customerUploadTokenPattern.MatchString(token) {
		writeCustomerUploadRedirect(w, "erro")
		return
	}
	if h.registrar == nil || h.storage == nil {
		writeCustomerUploadRedirect(w, "erro")
		return
	}

	request.Body = http.MaxBytesReader(w, request.Body, maxCustomerUploadBodyBytes)
	if err := request.ParseMultipartForm(maxCustomerAttachmentBytes); err != nil {
		if isCustomerUploadTooLarge(err) {
			writeCustomerUploadRedirect(w, "too_large")
		} else {
			writeCustomerUploadRedirect(w, "erro")
		}
		return
	}
	if request.MultipartForm != nil {
		defer request.MultipartForm.RemoveAll()
	}
	requestID := request.FormValue("request_id")
	if !attachmentIDPattern.MatchString(requestID) {
		writeCustomerUploadRedirect(w, "erro")
		return
	}
	previousID := request.FormValue("previous_id")
	if previousID != "" && !attachmentIDPattern.MatchString(previousID) {
		writeCustomerUploadRedirect(w, "erro")
		return
	}

	file, _, err := request.FormFile("file")
	if err != nil {
		writeCustomerUploadRedirect(w, "erro")
		return
	}
	defer file.Close()
	fileBytes, err := io.ReadAll(io.LimitReader(file, maxCustomerAttachmentBytes+1))
	if err != nil || len(fileBytes) == 0 {
		writeCustomerUploadRedirect(w, "erro")
		return
	}
	if len(fileBytes) > maxCustomerAttachmentBytes {
		writeCustomerUploadRedirect(w, "erro")
		return
	}
	mimeType, extension := sniffCustomerAttachment(fileBytes)
	if mimeType == "" {
		writeCustomerUploadRedirect(w, "tipo")
		return
	}

	previous := ""
	if previousID != "" {
		previous = previousID
	}
	decision, err := h.registrar.Register(request.Context(), token, requestID, previous, "", "", 0)
	if err != nil || decision != "ready" {
		if decision == "too_many" {
			writeCustomerUploadRedirect(w, "limite")
		} else {
			writeCustomerUploadRedirect(w, "erro")
		}
		return
	}

	fileID, err := newCustomerAttachmentID()
	if err != nil {
		writeCustomerUploadRedirect(w, "erro")
		return
	}
	objectPath := fmt.Sprintf("requests/%s/%s.%s", requestID, fileID, extension)
	if err := h.storage.Upload(request.Context(), objectPath, mimeType, bytes.NewReader(fileBytes)); err != nil {
		_ = h.storage.Remove(context.WithoutCancel(request.Context()), objectPath)
		writeCustomerUploadRedirect(w, "erro")
		return
	}

	decision, err = h.registrar.Register(request.Context(), token, requestID, previous, objectPath, mimeType, len(fileBytes))
	if err != nil {
		registered, lookupErr := h.registrar.Registered(request.Context(), objectPath)
		if lookupErr == nil && registered {
			writeCustomerUploadRedirect(w, "1")
			return
		}
		// Keep an object whose registration state could not be confirmed; the existing cleanup job handles true orphans.
		writeCustomerUploadRedirect(w, "erro")
		return
	}
	if decision == "ok" {
		writeCustomerUploadRedirect(w, "1")
		return
	}
	_ = h.storage.Remove(context.WithoutCancel(request.Context()), objectPath)
	if decision == "too_many" {
		writeCustomerUploadRedirect(w, "limite")
		return
	}
	writeCustomerUploadRedirect(w, "erro")
}

type RESTRegistrar struct {
	rpcEndpoint string
	tableURL    string
	key         string
	client      *http.Client
}

func NewRESTRegistrar(baseURL, serviceKey string, client *http.Client) (*RESTRegistrar, error) {
	base, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil || (base.Scheme != "https" && base.Scheme != "http") || base.Host == "" || base.User != nil || base.RawQuery != "" || base.Fragment != "" || strings.TrimSpace(serviceKey) == "" {
		return nil, errors.New("invalid customer attachment registration configuration")
	}
	root := strings.TrimRight(base.Path, "/")
	base.Path = root + "/rest/v1/rpc/register_customer_attachment_version"
	rpcEndpoint := base.String()
	base.Path = root + "/rest/v1/customer_request_attachments"
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	return &RESTRegistrar{rpcEndpoint: rpcEndpoint, tableURL: base.String(), key: serviceKey, client: client}, nil
}

func (r *RESTRegistrar) Register(ctx context.Context, token, requestID, previousID, objectPath, mimeType string, size int) (string, error) {
	var previous any
	if previousID != "" {
		previous = previousID
	}
	var path, mime any
	var fileSize any
	if objectPath != "" {
		path, mime, fileSize = objectPath, mimeType, size
	}
	body, err := json.Marshal(map[string]any{
		"p_token": token, "p_request_id": requestID, "p_previous_id": previous,
		"p_object_path": path, "p_mime": mime, "p_size": fileSize,
	})
	if err != nil {
		return "", errors.New("could not encode customer attachment registration")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, r.rpcEndpoint, bytes.NewReader(body))
	if err != nil {
		return "", errors.New("could not create customer attachment registration")
	}
	r.authorize(request)
	request.Header.Set("Content-Type", "application/json")
	response, err := r.client.Do(request)
	if err != nil {
		return "", errors.New("customer attachment registration failed")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return "", errors.New("customer attachment registration was refused")
	}
	var result string
	if err := json.NewDecoder(io.LimitReader(response.Body, 1024)).Decode(&result); err != nil {
		return "", errors.New("customer attachment registration returned an invalid result")
	}
	return result, nil
}

func (r *RESTRegistrar) Registered(ctx context.Context, objectPath string) (bool, error) {
	parsed, err := url.Parse(r.tableURL)
	if err != nil {
		return false, errors.New("could not create customer attachment lookup")
	}
	query := parsed.Query()
	query.Set("select", "id")
	query.Set("object_path", "eq."+objectPath)
	query.Set("limit", "1")
	parsed.RawQuery = query.Encode()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, parsed.String(), nil)
	if err != nil {
		return false, errors.New("could not create customer attachment lookup")
	}
	r.authorize(request)
	response, err := r.client.Do(request)
	if err != nil {
		return false, errors.New("customer attachment lookup failed")
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return false, errors.New("customer attachment lookup was refused")
	}
	var rows []struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 4096)).Decode(&rows); err != nil {
		return false, errors.New("customer attachment lookup returned invalid data")
	}
	return len(rows) > 0 && rows[0].ID != "", nil
}

func (r *RESTRegistrar) authorize(request *http.Request) {
	request.Header.Set("apikey", r.key)
	request.Header.Set("Authorization", "Bearer "+r.key)
	request.Header.Set("Accept", "application/json")
}

func sniffCustomerAttachment(data []byte) (string, string) {
	switch {
	case len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff:
		return "image/jpeg", "jpg"
	case len(data) >= 4 && data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4e && data[3] == 0x47:
		return "image/png", "png"
	case len(data) >= 4 && string(data[:4]) == "%PDF":
		return "application/pdf", "pdf"
	default:
		return "", ""
	}
}

func isCustomerUploadTooLarge(err error) bool {
	var maxBytesError *http.MaxBytesError
	return errors.As(err, &maxBytesError) || errors.Is(err, multipart.ErrMessageTooLarge)
}

func writeCustomerUploadRedirect(w http.ResponseWriter, flag string) {
	w.Header().Set("Location", "/cliente/atendimento?anexo="+url.QueryEscape(flag))
	w.WriteHeader(http.StatusSeeOther)
}

func newCustomerAttachmentID() (string, error) {
	var value [16]byte
	if _, err := rand.Read(value[:]); err != nil {
		return "", errors.New("could not generate customer attachment id")
	}
	value[6] = (value[6] & 0x0f) | 0x40
	value[8] = (value[8] & 0x3f) | 0x80
	encoded := make([]byte, 36)
	hex.Encode(encoded[0:8], value[0:4])
	encoded[8] = '-'
	hex.Encode(encoded[9:13], value[4:6])
	encoded[13] = '-'
	hex.Encode(encoded[14:18], value[6:8])
	encoded[18] = '-'
	hex.Encode(encoded[19:23], value[8:10])
	encoded[23] = '-'
	hex.Encode(encoded[24:36], value[10:16])
	return string(encoded), nil
}
