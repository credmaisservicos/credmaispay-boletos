package auth

import (
	"context"
	"encoding/json"
	"net/http"
)

type principalKey struct{}

func RequireUser(verifier *Verifier) func(http.Handler) http.Handler {
	return RequireUserWithFailure(verifier, writeUnauthorized)
}

func RequireUserWithFailure(verifier *Verifier, writeFailure func(http.ResponseWriter)) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
			if verifier == nil {
			writeFailure(w)
				return
			}
			principal, err := verifier.VerifyAuthorization(request.Header.Get("Authorization"))
			if err != nil {
			writeFailure(w)
				return
			}
			ctx := context.WithValue(request.Context(), principalKey{}, principal)
			next.ServeHTTP(w, request.WithContext(ctx))
		})
	}
}

func UserFromContext(ctx context.Context) (AccessToken, bool) {
	principal, ok := ctx.Value(principalKey{}).(AccessToken)
	return principal, ok
}

func writeUnauthorized(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusUnauthorized)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": "unauthorized"})
}
