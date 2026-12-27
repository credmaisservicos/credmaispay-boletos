package customercontracts

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCustomerContractRPCUnderAuthenticatedRole(t *testing.T) {
	adminURL := os.Getenv("GO_CUSTOMER_CONTRACTS_TEST_ADMIN_URL")
	if adminURL == "" {
		t.Skip("GO_CUSTOMER_CONTRACTS_TEST_ADMIN_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, adminURL)
	if err != nil {
		t.Fatal("create isolated PostgreSQL pool")
	}
	defer pool.Close()
	store := NewPostgreSQLStore(pool)
	contract, err := store.Get(ctx, testToken, testSale)
	if err != nil {
		t.Fatalf("customer_contract RPC under authenticated role: %v", err)
	}
	if contract != nil {
		t.Fatal("an unknown customer session unexpectedly received a contract")
	}
}
