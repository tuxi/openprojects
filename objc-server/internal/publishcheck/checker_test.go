package publishcheck

import "testing"

func TestResultBlockedOnlyCountsBlocks(t *testing.T) {
	if (Result{WarnCount: 3}).Blocked() {
		t.Fatal("warnings alone must not block publish")
	}
	if !(Result{BlockCount: 1}).Blocked() {
		t.Fatal("any block must block publish")
	}
	if !(Violation{Severity: "block"}).isBlock() {
		t.Fatal("severity block must be recognized")
	}
	if (Violation{Severity: "warn"}).isBlock() {
		t.Fatal("severity warn must not be recognized as block")
	}
}

func TestEmpty(t *testing.T) {
	if !empty(nil) || !empty(new(string)) {
		t.Fatal("nil and empty string must be empty")
	}
	s := "x"
	if empty(&s) {
		t.Fatal("non-empty string must not be empty")
	}
}
