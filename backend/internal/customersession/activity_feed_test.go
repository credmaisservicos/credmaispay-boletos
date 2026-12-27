package customersession

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type fakeActivityFeedStore struct {
	feed  ActivityFeed
	err   error
	calls int
	token string
}

func (s *fakeActivityFeedStore) CustomerActivityFeed(_ context.Context, token string) (ActivityFeed, error) {
	s.calls++
	s.token = token
	return s.feed, s.err
}

func TestCustomerActivityFeedRequiresSessionAndReturnsPrivateJSON(t *testing.T) {
	token := strings.Repeat("A", 43)
	feed := ActivityFeed{
		Announcements: []byte(`[{"id":"announcement"}]`),
		Notices:       []byte(`[{"id":"notice"}]`),
		Preferences:   []byte(`[]`),
	}
	for _, test := range []struct {
		name       string
		auth       []string
		store      *fakeActivityFeedStore
		wantStatus int
		wantCalls  int
	}{
		{name: "success", auth: []string{"Bearer " + token}, store: &fakeActivityFeedStore{feed: feed}, wantStatus: http.StatusOK, wantCalls: 1},
		{name: "missing session", store: &fakeActivityFeedStore{}, wantStatus: http.StatusUnauthorized},
		{name: "duplicate session header", auth: []string{"Bearer " + token, "Bearer " + token}, store: &fakeActivityFeedStore{}, wantStatus: http.StatusUnauthorized},
		{name: "database unavailable", auth: []string{"Bearer " + token}, wantStatus: http.StatusServiceUnavailable},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPost, "/api/actions/customer/activity-feed", nil)
			for _, value := range test.auth {
				request.Header.Add("Authorization", value)
			}
			response := httptest.NewRecorder()
			var store ActivityFeedStore
			if test.store != nil {
				store = test.store
			}
			NewActivityFeedHandler(store).Post(response, request)
			calls := 0
			if test.store != nil {
				calls = test.store.calls
			}
			if response.Code != test.wantStatus || calls != test.wantCalls {
				t.Fatalf("status/calls = %d/%d; want %d/%d", response.Code, calls, test.wantStatus, test.wantCalls)
			}
			if test.name == "success" {
				if test.store.token != token || !strings.Contains(response.Body.String(), `"announcements":[{"id":"announcement"}]`) || !strings.Contains(response.Body.String(), `"notices":[{"id":"notice"}]`) {
					t.Fatalf("token/feed = %q/%s", test.store.token, response.Body.String())
				}
			}
			if response.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("cache-control = %q", response.Header().Get("Cache-Control"))
			}
		})
	}
}
