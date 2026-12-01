package config

import "testing"

func TestStorageEnabledRequiresAllCredentials(t *testing.T) {
	base := Storage{Endpoint: "minio:9000", AccessKey: "a", SecretKey: "s", Bucket: "b"}
	if !base.Enabled() {
		t.Fatal("complete storage config must be enabled")
	}
	base.SecretKey = ""
	if base.Enabled() {
		t.Fatal("missing secret must disable storage")
	}
}

func TestEnvBool(t *testing.T) {
	t.Setenv("OBJC_TEST_BOOL", "true")
	if !envBool("OBJC_TEST_BOOL", false) {
		t.Fatal("true should parse")
	}
	t.Setenv("OBJC_TEST_BOOL", "not-a-bool")
	if envBool("OBJC_TEST_BOOL", true) != true {
		t.Fatal("invalid value must fall back to default")
	}
}
