package auth

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func TestVerifyAuthorizationAcceptsSupabaseUserToken(t *testing.T) {
	privateKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	verifier := testVerifier(t, &privateKey.PublicKey)
	header := "Bearer " + signClaims(t, privateKey, baseClaims())

	accessToken, err := verifier.VerifyAuthorization(header)
	if err != nil {
		t.Fatalf("VerifyAuthorization() error = %v", err)
	}
	if accessToken.Subject != "123e4567-e89b-12d3-a456-426614174000" {
		t.Fatalf("Subject = %q", accessToken.Subject)
	}
	if accessToken.Claims["aal"] != "aal2" {
		t.Fatalf("MFA claim was not preserved: %#v", accessToken.Claims["aal"])
	}
}

func TestVerifyAuthorizationRejectsInvalidTokens(t *testing.T) {
	privateKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	verifier := testVerifier(t, &privateKey.PublicKey)

	tests := []struct {
		name   string
		header string
	}{
		{name: "missing bearer"},
		{name: "malformed bearer", header: "Bearer one two"},
		{name: "expired", header: "Bearer " + signClaims(t, privateKey, map[string]any{
			"iss": "https://auth.example.test/auth/v1", "aud": "authenticated", "sub": "123e4567-e89b-12d3-a456-426614174000", "role": "authenticated", "exp": time.Now().Add(-time.Minute).Unix(),
		})},
		{name: "wrong issuer", header: "Bearer " + signClaims(t, privateKey, claimsWith("iss", "https://other.example.test/auth/v1"))},
		{name: "wrong audience", header: "Bearer " + signClaims(t, privateKey, claimsWith("aud", "anon"))},
		{name: "wrong database role", header: "Bearer " + signClaims(t, privateKey, claimsWith("role", "service_role"))},
		{name: "anonymous user", header: "Bearer " + signClaims(t, privateKey, claimsWith("is_anonymous", true))},
		{name: "invalid subject", header: "Bearer " + signClaims(t, privateKey, claimsWith("sub", "not-a-uuid"))},
		{name: "unsupported signing algorithm", header: "Bearer " + signHS256Claims(t, baseClaims())},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if _, err := verifier.VerifyAuthorization(test.header); err != ErrUnauthorized {
				t.Fatalf("VerifyAuthorization() error = %v, want ErrUnauthorized", err)
			}
		})
	}
}

func TestNewHS256VerifierPreservesLegacySupabaseTokens(t *testing.T) {
	const secret = "test-only-secret-with-at-least-32-characters"
	config := Config{Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated"}
	verifier, err := NewHS256Verifier(config, secret)
	if err != nil {
		t.Fatal(err)
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims(baseClaims()))
	signed, err := token.SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := verifier.VerifyAuthorization("Bearer " + signed); err != nil {
		t.Fatalf("legacy HS256 token rejected: %v", err)
	}
	if _, err := NewHS256Verifier(config, "short-secret"); err == nil {
		t.Fatal("short legacy secret accepted")
	}
}

func TestNewSupabaseVerifierRequiresExplicitSigningMode(t *testing.T) {
	base := Config{Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated"}
	for _, test := range []struct {
		name   string
		config Config
	}{
		{name: "missing mode", config: base},
		{name: "unknown mode", config: Config{Mode: "automatic", Issuer: base.Issuer, Audience: base.Audience}},
		{name: "HS256 secret missing", config: Config{Mode: "hs256", Issuer: base.Issuer, Audience: base.Audience}},
		{name: "JWKS must use HTTPS", config: Config{Mode: "jwks", JWKSURL: "http://auth.example.test/jwks.json", Issuer: base.Issuer, Audience: base.Audience, Algorithms: []string{"ES256"}}},
	} {
		t.Run(test.name, func(t *testing.T) {
			if _, err := NewSupabaseVerifier(t.Context(), test.config, ""); err == nil {
				t.Fatal("invalid signing configuration accepted")
			}
		})
	}
}

func TestNewVerifierRequiresTrustedConfiguration(t *testing.T) {
	keyFunc := func(*jwt.Token) (any, error) { return nil, nil }
	base := Config{JWKSURL: "https://auth.example.test/.well-known/jwks.json", Issuer: "https://auth.example.test/auth/v1", Audience: "authenticated", Algorithms: []string{"ES256"}}
	tests := []struct {
		name   string
		change func(*Config)
	}{
		{name: "missing issuer", change: func(c *Config) { c.Issuer = "" }},
		{name: "missing audience", change: func(c *Config) { c.Audience = "" }},
		{name: "missing algorithm", change: func(c *Config) { c.Algorithms = nil }},
		{name: "symmetric algorithm", change: func(c *Config) { c.Algorithms = []string{"HS256"} }},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			config := base
			test.change(&config)
			if _, err := NewVerifier(config, keyFunc); err == nil {
				t.Fatal("NewVerifier() error = nil")
			}
		})
	}
}

func TestValidateJWKSURLRejectsUnsafeLocations(t *testing.T) {
	for _, raw := range []string{
		"http://auth.example.test/jwks.json",
		"https://user:pass@auth.example.test/jwks.json",
		"https://auth.example.test/jwks.json#fragment",
	} {
		t.Run(raw, func(t *testing.T) {
			if _, err := validateJWKSURL(raw); err == nil {
				t.Fatal("unsafe JWKS URL accepted")
			}
		})
	}
}

func TestRequireUserAttachesVerifiedPrincipalAndRejectsMissingToken(t *testing.T) {
	privateKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	verifier := testVerifier(t, &privateKey.PublicKey)
	called := false
	handler := RequireUser(verifier)(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		called = true
		principal, ok := UserFromContext(request.Context())
		if !ok || principal.Subject != "123e4567-e89b-12d3-a456-426614174000" {
			t.Errorf("verified principal missing from request context: %#v", principal)
		}
		w.WriteHeader(http.StatusNoContent)
	}))

	unauthorized := httptest.NewRecorder()
	handler.ServeHTTP(unauthorized, httptest.NewRequest(http.MethodGet, "/protected", nil))
	if unauthorized.Code != http.StatusUnauthorized || called {
		t.Fatalf("missing token: status=%d handler-called=%t", unauthorized.Code, called)
	}

	request := httptest.NewRequest(http.MethodGet, "/protected", nil)
	request.Header.Set("Authorization", "Bearer "+signClaims(t, privateKey, baseClaims()))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusNoContent || !called {
		t.Fatalf("verified token: status=%d handler-called=%t", response.Code, called)
	}
}

func testVerifier(t *testing.T, publicKey *ecdsa.PublicKey) *Verifier {
	t.Helper()
	keyFunc := func(*jwt.Token) (any, error) { return publicKey, nil }
	verifier, err := NewVerifier(Config{
		JWKSURL:    "https://auth.example.test/.well-known/jwks.json",
		Issuer:     "https://auth.example.test/auth/v1",
		Audience:   "authenticated",
		Algorithms: []string{"ES256"},
	}, keyFunc)
	if err != nil {
		t.Fatal(err)
	}
	return verifier
}

func baseClaims() map[string]any {
	return map[string]any{
		"iss": "https://auth.example.test/auth/v1", "aud": "authenticated", "sub": "123e4567-e89b-12d3-a456-426614174000",
		"role": "authenticated", "aal": "aal2", "exp": time.Now().Add(time.Minute).Unix(),
	}
}

func claimsWith(key string, value any) map[string]any {
	claims := baseClaims()
	claims[key] = value
	return claims
}

func signClaims(t *testing.T, privateKey *ecdsa.PrivateKey, claims map[string]any) string {
	t.Helper()
	token := jwt.NewWithClaims(jwt.SigningMethodES256, jwt.MapClaims(claims))
	signed, err := token.SignedString(privateKey)
	if err != nil {
		t.Fatal(err)
	}
	return signed
}

func signHS256Claims(t *testing.T, claims map[string]any) string {
	t.Helper()
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims(claims))
	signed, err := token.SignedString([]byte("test-only-secret"))
	if err != nil {
		t.Fatal(err)
	}
	return signed
}
