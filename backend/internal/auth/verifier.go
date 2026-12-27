package auth

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"

	"github.com/MicahParks/keyfunc/v3"
	"github.com/golang-jwt/jwt/v5"
)

var (
	ErrUnauthorized = errors.New("unauthorized")
	userIDPattern   = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

type Config struct {
	Mode       string
	JWKSURL    string
	Issuer     string
	Audience   string
	Algorithms []string
}

type AccessToken struct {
	Subject string
	Claims  jwt.MapClaims
}

type Verifier struct {
	parser *jwt.Parser
	keys   jwt.Keyfunc
}

func NewVerifier(config Config, keys jwt.Keyfunc) (*Verifier, error) {
	if keys == nil {
		return nil, errors.New("JWT verification keys are required")
	}
	if err := validateIssuerAudience(config); err != nil {
		return nil, err
	}
	if len(config.Algorithms) == 0 {
		return nil, errors.New("JWT signing algorithms are required")
	}
	for _, algorithm := range config.Algorithms {
		if !allowedAsymmetricAlgorithm(algorithm) {
			return nil, fmt.Errorf("unsupported asymmetric JWT signing algorithm %q", algorithm)
		}
	}

	parser := jwt.NewParser(
		jwt.WithValidMethods(config.Algorithms),
		jwt.WithIssuer(config.Issuer),
		jwt.WithAudience(config.Audience),
		jwt.WithExpirationRequired(),
	)
	return &Verifier{parser: parser, keys: keys}, nil
}

func NewRemoteVerifier(ctx context.Context, config Config) (*Verifier, error) {
	if _, err := validateJWKSURL(config.JWKSURL); err != nil {
		return nil, err
	}
	keys, err := keyfunc.NewDefaultCtx(ctx, []string{config.JWKSURL})
	if err != nil {
		return nil, errors.New("could not load Supabase JWKS")
	}
	verifier, err := NewVerifier(config, keys.Keyfunc)
	if err != nil {
		return nil, err
	}
	return verifier, nil
}

func NewSupabaseVerifier(ctx context.Context, config Config, legacySecret string) (*Verifier, error) {
	switch strings.ToLower(strings.TrimSpace(config.Mode)) {
	case "jwks":
		return NewRemoteVerifier(ctx, config)
	case "hs256":
		return NewHS256Verifier(config, legacySecret)
	default:
		return nil, errors.New("Supabase JWT mode must be explicitly set to jwks or hs256")
	}
}

// NewHS256Verifier supports Supabase installations that still sign user access
// tokens with the legacy shared JWT secret. The secret must come from a private
// server environment variable and must never be written to logs or responses.
func NewHS256Verifier(config Config, secret string) (*Verifier, error) {
	if err := validateIssuerAudience(config); err != nil {
		return nil, err
	}
	if len(secret) < 32 {
		return nil, errors.New("legacy JWT secret must contain at least 32 bytes")
	}
	secretBytes := []byte(secret)
	keyFunc := func(token *jwt.Token) (any, error) {
		if token.Method != jwt.SigningMethodHS256 {
			return nil, ErrUnauthorized
		}
		return secretBytes, nil
	}
	parser := jwt.NewParser(
		jwt.WithValidMethods([]string{"HS256"}),
		jwt.WithIssuer(config.Issuer),
		jwt.WithAudience(config.Audience),
		jwt.WithExpirationRequired(),
	)
	return &Verifier{parser: parser, keys: keyFunc}, nil
}

func (v *Verifier) VerifyAuthorization(header string) (AccessToken, error) {
	parts := strings.Fields(header)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") || parts[1] == "" {
		return AccessToken{}, ErrUnauthorized
	}

	claims := jwt.MapClaims{}
	token, err := v.parser.ParseWithClaims(parts[1], claims, v.keys)
	if err != nil || token == nil || !token.Valid {
		return AccessToken{}, ErrUnauthorized
	}

	if claims["role"] != "authenticated" || claims["is_anonymous"] == true {
		return AccessToken{}, ErrUnauthorized
	}
	subject, ok := claims["sub"].(string)
	if !ok || !userIDPattern.MatchString(subject) {
		return AccessToken{}, ErrUnauthorized
	}
	return AccessToken{Subject: strings.ToLower(subject), Claims: claims}, nil
}

func validateJWKSURL(raw string) (*url.URL, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Scheme != "https" || parsed.Host == "" || parsed.User != nil || parsed.Fragment != "" {
		return nil, errors.New("JWKS URL must be an HTTPS URL without user information or a fragment")
	}
	return parsed, nil
}

func validateIssuerAudience(config Config) error {
	if strings.TrimSpace(config.Issuer) == "" || strings.TrimSpace(config.Audience) == "" {
		return errors.New("JWT issuer and audience are required")
	}
	return nil
}

func allowedAsymmetricAlgorithm(algorithm string) bool {
	switch algorithm {
	case "ES256", "ES384", "ES512", "EdDSA", "RS256", "RS512":
		return true
	default:
		return false
	}
}
