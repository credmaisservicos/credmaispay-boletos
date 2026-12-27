package customersession

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"
)

type ActivityFeed struct {
	Announcements json.RawMessage `json:"announcements"`
	Notices       json.RawMessage `json:"notices"`
	Preferences   json.RawMessage `json:"preferences"`
}

type ActivityFeedStore interface {
	CustomerActivityFeed(context.Context, string) (ActivityFeed, error)
}

type ActivityFeedHandler struct{ store ActivityFeedStore }

func NewActivityFeedHandler(store ActivityFeedStore) *ActivityFeedHandler {
	return &ActivityFeedHandler{store: store}
}

func (h *ActivityFeedHandler) Post(w http.ResponseWriter, request *http.Request) {
	token, ok := customerBearer(request)
	if !ok {
		writeActivityFeed(w, http.StatusUnauthorized, ActivityFeed{})
		return
	}
	if h.store == nil {
		writeActivityFeed(w, http.StatusServiceUnavailable, ActivityFeed{})
		return
	}
	feed, err := h.store.CustomerActivityFeed(request.Context(), token)
	if err != nil {
		writeActivityFeed(w, http.StatusServiceUnavailable, ActivityFeed{})
		return
	}
	writeActivityFeed(w, http.StatusOK, feed)
}

func writeActivityFeed(w http.ResponseWriter, status int, feed ActivityFeed) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(feed)
}

type PostgreSQLActivityFeedStore struct{ pool *pgxpool.Pool }

func NewPostgreSQLActivityFeedStore(pool *pgxpool.Pool) *PostgreSQLActivityFeedStore {
	return &PostgreSQLActivityFeedStore{pool: pool}
}

func (s *PostgreSQLActivityFeedStore) CustomerActivityFeed(ctx context.Context, token string) (ActivityFeed, error) {
	if s == nil || s.pool == nil {
		return ActivityFeed{}, errors.New("customer activity feed database is unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return ActivityFeed{}, errors.New("could not begin customer activity feed transaction")
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE authenticated"); err != nil {
		return ActivityFeed{}, errors.New("database login cannot assume authenticated role")
	}
	var feed ActivityFeed
	for _, query := range []struct {
		name string
		dest *json.RawMessage
	}{
		{`select public.customer_announcements_list($1::text)`, &feed.Announcements},
		{`select public.customer_notices_list($1::text)`, &feed.Notices},
		{`select public.customer_activity_preferences($1::text)`, &feed.Preferences},
	} {
		var raw []byte
		if err := tx.QueryRow(ctx, query.name, token).Scan(&raw); err != nil {
			return ActivityFeed{}, errors.New("customer activity feed RPC failed")
		}
		*query.dest = json.RawMessage(raw)
	}
	if err := tx.Commit(ctx); err != nil {
		return ActivityFeed{}, errors.New("could not commit customer activity feed transaction")
	}
	return feed, nil
}
