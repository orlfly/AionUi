## REMOVED Requirements

### Requirement: Encrypted key persistence in main process

**Reason**: No Kaneo API key is created or stored. Session credentials are owned by `kaneo-identity-session`.

**Migration**: Delete all stored Kaneo credential ciphertexts during the one-time reset.

### Requirement: No plaintext in renderer-persistent state

**Reason**: This requirement protected API keys that no longer exist. Token isolation is defined by `kaneo-agent-token-broker`.

**Migration**: Remove API-key fields from assistant, context, and config payloads.

### Requirement: Env injection by reference

**Reason**: MCP no longer resolves an API-key env reference. It receives a short-lived token and refresh channel from `kaneo-agent-token-broker`.

**Migration**: Replace `envRef: kaneo:<contextId>` with the token-broker spawn configuration.

### Requirement: Encryption availability fallback

**Reason**: API-key persistence and its safeStorage fallback are removed.

**Migration**: No plaintext or memory-only API-key option is offered. Session storage uses AionCore encryption.

### Requirement: Expiry awareness

**Reason**: API-key expiry no longer exists. Session and token expiry are handled by `kaneo-identity-session` and `kaneo-agent-token-broker`.

**Migration**: Remove key-expiry warnings and replace them with login-required and token-refresh states.
