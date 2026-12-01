package identity

import (
	"testing"

	"golang.org/x/crypto/bcrypt"
)

func TestHashPasswordIsSaltedAndVerifiable(t *testing.T) {
	h1, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	h2, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatal(err)
	}
	if h1 == h2 {
		t.Fatal("bcrypt hashes must be salted; two hashes should differ")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(h1), []byte("correct horse battery staple")); err != nil {
		t.Fatalf("password should verify: %v", err)
	}
	if err := bcrypt.CompareHashAndPassword([]byte(h1), []byte("wrong password")); err == nil {
		t.Fatal("wrong password must not verify")
	}
}
