# ADR-0006: The demo's Azure resources are Terraform, with state in a backend outside the group it manages

- **Status:** accepted
- **Date:** 2026-12-08
- **Decided by:** the repository owner, in a session with Claude Code

## Context

`docs/adr/ADR-0004-azure-demo-decisions.md` decided **what** exists: the model,
the region, the deployment type, the two identities and their roles, the
retention rule, the budget. It said nothing about **how** any of it is created,
because when it was written nothing had been created at all.

On 2026-12-08 the resources were built by hand with `az` and the commands were
written into `docs/DEPLOYMENT.md`, which is what that file's own "Other hosts"
rule and ADR-0004's consequence list ask for. That records how they were made
once. It does not let anybody delete them while the demo is not running and get
them back when it is, which is what the owner then asked for: the demo is shown
on a day, and the resources bill on all the other days.

Two questions followed, and neither had an answer written down anywhere: what
creates and destroys the resources, and where the record of what currently
exists is kept.

## Decision

### The resources are managed by Terraform, in `infra/`

The resources ADR-0004 describes are declared in `infra/*.tf` and
managed with `terraform plan`, `apply` and `destroy`. Written against Terraform
1.15.8 and the `azurerm` provider 4.81.0, pinned by `infra/.terraform.lock.hcl`.

**Terraform was chosen because the owner asked for it**, not because it was
compared against Bicep and won. It is already installed on the machine, and the
subscription already carries a `rg-terraform-state` group from another project,
so the tooling and its habits are familiar here. That is an adequate reason and
it is recorded as the real one.

The configuration was **imported onto the resources that already existed**
rather than recreating them, so `terraform plan` reporting no changes is
evidence that the configuration describes them, not a claim that it does.

`docs/DEPLOYMENT.md` keeps the hand-built record. Its Azure section opens by
saying that `infra/` owns these resources now, because without that pointer a
reader who loaded the file `AGENTS.md` names for deployment work would follow
it and create a second set.

### `purge_soft_delete_on_destroy` is set explicitly

Deleting an Azure OpenAI account soft-deletes it, and the custom subdomain
stays reserved across all of `*.openai.azure.com` until the account is purged
or 48 hours pass. `shop-ai` is the only destination both sample policies
approve, so a rebuild inside that window fails on the one name the demo cannot
do without.

The provider's default is already `true`. It is written out anyway, because a
default that the whole point of this directory depends on should not be
something the next reader has to go and look up.

### State lives in Azure Blob Storage, not in a local file

| | |
| --- | --- |
| Resource group | `rg-dataflow-auditor-tfstate` |
| Storage account | `stdataflowauditortfstate` |
| Container | `tfstate` |
| Region | `germanywestcentral` |

**The backend sits outside `rg-dataflow-auditor` because that group is exactly
what `terraform destroy` removes.** A state store inside it would delete its
own state halfway through the one operation this whole arrangement exists to
support. This is the constraint that decides the layout; everything else in
this section follows from treating the state file as what it is.

**Shared key access is disabled on the backend account.** Entra authentication
only, with `use_azuread_auth = true`. ADR-0004 line 90 says "No keys and no
connection strings anywhere"; an account with shared key access on has a key to
leak whether or not anybody uses it.

**Blob versioning is on, with 30 day soft delete.** The state file holds the
mapping to every resource and, because the provider reads them back,
live storage account keys and connection strings. A bad write with no history
means re-importing them all by hand.

Nothing about the state goes into git. `.gitignore` excludes the state file,
its backups, `terraform.tfvars` and saved plan files under the three names
`-out=` is usually given, because a saved plan embeds the state it was made
from and therefore the same keys. `.terraform.lock.hcl` is committed, pinning
the provider the way `package-lock.json` pins the dependencies.

### The backend's own two resources are not managed by Terraform

`rg-dataflow-auditor-tfstate` and `stdataflowauditortfstate` are created with
`az`, and `infra/README.md` records those commands. A configuration that
manages the store holding its own state is the standard bootstrap trap: the
first `apply` has nowhere to write, and a later `destroy` deletes the record of
what it is destroying while destroying it.

Two resources created once and documented is the smaller cost.

## Alternatives considered

- **Leave the state in a local file.** What existed before this ADR, and
  rejected once the backend question was asked at all: it lives on one machine,
  it is not backed up, and it holds live keys. Losing it does not lose the
  resources, but it does mean re-importing them all by hand.
- **A shell script of `az` commands to destroy and recreate.** Simpler, no state
  file to protect, no provider to pin. Rejected because it answers only half the
  ask: it can tear down and build, but it cannot say what currently exists or
  what would change, and the difference this configuration surfaced on day one
  (the storage account's TLS floor) is exactly the kind of thing such a script
  would hide.
- **Bicep or ARM templates.** The strongest alternative and the one not tested:
  Azure-native, no state file to protect, no keys at rest, and the live resource
  graph is the state. Not chosen because Terraform was what was asked for and
  what is installed. If the state file ever becomes a liability rather than a
  convenience, this is the thing to reconsider, and this paragraph is why.
- **Reuse `rg-terraform-state` and its `learningstepstfstate29` account.**
  Creates nothing new. Rejected: it belongs to another project whose group
  somebody could clean up without knowing this depends on it, it sits in
  `westeurope` while everything else is in `germanywestcentral`, and its TLS
  floor is `TLS1_0`.
- **Put the backend in `rg-dataflow-auditor`.** One group instead of two.
  Rejected for the reason given above: `destroy` would eat its own state.
- **Manage the backend with a second Terraform configuration.** Moves the
  bootstrap problem rather than solving it, and adds a second state file that
  then needs its own home.

## Consequences

- **The same resources are now described in two places**: `docs/DEPLOYMENT.md`
  as `az` commands and `infra/` as Terraform. They can drift. The pointer at
  the top of the Azure section is what keeps the second one from being followed
  by mistake, and it is the thing to check when either changes.
- **A rebuild depends on the subdomain purge behaving as documented**, and that
  has not been observed. No full destroy and rebuild has been run. If the purge
  does not work, `shop-ai` is unavailable for up to 48 hours and with it the
  only destination both sample policies approve.
- **The one pending difference has been applied.** The storage account was
  created by hand at the Azure default `min_tls_version` of `TLS1_0`; the
  configuration said `TLS1_2`, and `terraform apply` on 2026-12-08 moved it.
  `terraform plan` now reports no changes. For anybody other than the owner it
  still reports one, because `budget_contact_emails` is their own address and
  not the one the live budget carries.
- **Deleting the backend's two resources loses the state**, and nothing in
  Terraform will stop that, because nothing in Terraform owns them.
  Recoverable: `infra/README.md` records the resource ID patterns and
  `terraform import` is how the current state was built in the first place.
- **Running Terraform needs a signed-in account** with a data-plane role on the
  backend account, because shared key access is off there. `az login` is now
  the first of the first-time steps.
- **ADR-0004's "no keys and no connection strings anywhere" is still not true of
  the demo resources themselves.** Key based authentication remains enabled on
  the Azure OpenAI account and on the event log storage account: neither
  `local_auth_enabled` nor `shared_access_key_enabled` is set. The security pass
  on `f703533` raised it, it changes live state, and it is left open here rather
  than decided quietly. It is the next thing this ADR's area owes a decision.
- **Cost is pennies**: one Standard_LRS account holding a file of a few hundred
  kilobytes.

## Verification

Observed on 2026-12-08, in this subscription, not recalled:

- **The resources, fourteen at the time.** `terraform plan -destroy` listed
  fourteen and nothing else; all fourteen were imported, each returning
  success. ADR-0007 later added the App Service plan and web app, so the count
  is no longer fourteen; the import evidence is unchanged.
- **`terraform plan` reported exactly one change**, `min_tls_version` `TLS1_0`
  to `TLS1_2`, and nothing more. It was applied from a saved plan later the
  same day: `0 added, 1 changed, 0 destroyed`, the account now reports
  `TLS1_2`, and `plan` says the infrastructure matches the configuration.
- **The state really does hold credentials.** Field names read out of the local
  state file include `primary_access_key`, `secondary_access_key` and
  `primary_connection_string` for the storage account.
- **The backend account rejects keys.** Created with
  `--allow-shared-key-access false`, and the account reports `sharedKey: false`,
  `publicBlob: false`, `tls: TLS1_2`. Creating the container required a
  data-plane role assignment first, which is that setting working.
- **Versioning and soft delete are on**: `isVersioningEnabled` true,
  `deleteRetentionPolicy` enabled at 30 days.
- **The migration happened and the backend works.** `terraform init
  -migrate-state` acquired and released a state lock against the blob,
  `dataflow-auditor.tfstate` is listed in the container at 33350 bytes,
  `terraform state list` returned fourteen resources from it, and a `plan` run
  against the remote state reported, at that point, the single TLS difference
  and nothing else. That difference has since been applied; `plan` now reports
  no changes.
- **`purge_soft_delete_on_destroy` exists in the provider actually installed.**
  Read out of `terraform providers schema -json` for `azurerm` 4.81.0, not from
  the documentation site.
- **The soft delete behaviour it guards** is Microsoft's, read on 2026-12-08
  from `learn.microsoft.com/azure/ai-services/recover-purge-resources` and the
  `az cognitiveservices account purge` reference.
- **The ignore rules work.** `git check-ignore` confirms the state file, its
  backups, `terraform.tfvars` and all three saved-plan names are excluded, and
  that `terraform.tfvars.example` is not.

Not verified:

- **No destroy and rebuild has been run**, so the round trip is reasoned from
  documentation rather than observed. This is the single largest gap.
- **No inference call has been made.** The deployment reports `Succeeded`; that
  it answers is not observed.
- **The `created-on` tag's source was not identified.** All eight resource
  groups carry one, including several created months before this work, and the
  only policy assignment visible at subscription scope is `ASC Default`, which
  is not a tagging policy. The five tagged resources ignore tag changes; what
  writes the tag sits above this account's visibility.
