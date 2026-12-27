package storeapi

import (
	"errors"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestTranslateQueryErrorPreservesInvalidQuerySQLState(t *testing.T) {
	if !errors.Is(translateQueryError(&pgconn.PgError{Code: "22023"}), ErrInvalidQuery) {
		t.Fatal("SQLSTATE 22023 was not translated to invalid query")
	}
	if errors.Is(translateQueryError(&pgconn.PgError{Code: "08006"}), ErrInvalidQuery) {
		t.Fatal("database connection failure was misclassified as invalid query")
	}
}
