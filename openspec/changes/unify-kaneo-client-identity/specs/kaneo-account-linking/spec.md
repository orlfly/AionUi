## REMOVED Requirements

### Requirement: Per-user identity link

**Reason**: AionUi no longer maintains a separate link record. The authenticated Kaneo session is the identity, and the mapped AionUi user is created by `kaneo-identity-session`.

**Migration**: Delete every stored Kaneo link when upgrading. The user signs in with Kaneo credentials on the new login screen.

### Requirement: Automatic provisioning through the Kaneo administrator

**Reason**: Administrator-assisted provisioning and API-key issuance duplicate Kaneo account management and require storing administrator credentials on every client.

**Migration**: Remove administrator credentials from AionCore and client configuration. Existing accounts continue to exist in Kaneo; users authenticate with their own credentials.

### Requirement: Personal team provisioning

**Reason**: Team creation is a Kaneo onboarding concern and is no longer part of AionUi login.

**Migration**: No automatic team is created. Users create or join teams through the Kaneo deployment's administration path before using Projects.

### Requirement: Manual link for existing Kaneo accounts

**Reason**: Manual linking existed only to obtain an API key. Login now authenticates the existing account directly.

**Migration**: Replace the manual-link form with the login form. No password is persisted.

### Requirement: Encrypted credential storage

**Reason**: API-key storage is removed. The login session credential is stored by `kaneo-identity-session` and is never exposed as a link credential.

**Migration**: Delete all linked credential ciphertexts during the one-time reset.

### Requirement: Automatic re-link on authentication failure

**Reason**: Re-linking was an API-key rotation workaround. A rejected Kaneo session now requires the user to sign in again.

**Migration**: Return `KANEO_NEEDS_LOGIN` and route the renderer to the login screen instead of attempting re-link.

### Requirement: Link status contract

**Reason**: Link status is replaced by the AionCore session and service state.

**Migration**: Remove link, unlink, and manual-link endpoints. Expose session state and `KANEO_NEEDS_LOGIN` through the identity session API.

### Requirement: Administrator credential safety

**Reason**: No administrator credential is stored or used by AionCore after this change.

**Migration**: Delete stored administrator credentials and remove the related warnings.

### Requirement: Link attempt rate limiting

**Reason**: Rate limiting moves to the login endpoint, which is the only credential submission path.

**Migration**: Apply the existing login rate limiter to Kaneo credential attempts.
