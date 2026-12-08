# The demo's Azure resources, as Terraform

Tear them down when the demo is not running, build them back when it is.

Every decision these files carry out is
`docs/adr/ADR-0004-azure-demo-decisions.md`. Read that first. This directory mostly
repeats those choices in a form that can be destroyed and rebuilt, but it does
make a few of its own, and they are all about how the resources are managed
rather than what the demo shows: the provider pin, `min_tls_version`, ignoring
the `created-on` tag, and purging on destroy. Each is explained where it
appears. `docs/DEPLOYMENT.md` records the same resources as the `az`
commands that built them by hand the first time.

Written against Terraform 1.15.8 and the `azurerm` provider 4.81.0, which
`.terraform.lock.hcl` pins.

## First time on a machine

```bash
az login                                       # the provider needs a signed-in account
cp terraform.tfvars.example terraform.tfvars   # then fill it in
terraform init
```

`terraform.tfvars` is not committed. It holds four values, none of which
belongs in the repository: the subscription ID, the address the budget alert
emails, and the `auth_client_id` and `tenant_id` the sign-in uses.
`terraform.tfvars.example` lists all four.

**There is nothing extra to do on a second machine.** State is shared, so
`terraform init` attaches to the state that already describes the
resources; it does not start empty and nothing needs importing. What `init`
does need is `Storage Blob Data Contributor` on `stdataflowauditortfstate`,
without which it fails on the backend rather than on the resources. The import
route is for losing the state, and it is under State below.

`terraform plan` is the right first command on any machine. For the owner it
reports no changes. For anybody else it reports one, the budget notification,
because `budget_contact_emails` is their address and not the one the live
budget carries.

## Build

```bash
terraform plan     # read it
terraform apply
terraform output   # app_url, the endpoint, the client IDs, the names parts B to D need
```

**After a rebuild, set the sign-in secret again before anybody tries the URL.**
`terraform destroy` removes `rg-dataflow-auditor`, so the web app and its app
settings go with it, and `apply` creates a new web app whose settings are
empty. Easy Auth is still configured and still points at
`MICROSOFT_PROVIDER_AUTHENTICATION_SECRET`, which no longer exists, so every
sign-in fails. **`terraform plan` will not tell you**: `main.tf` ignores
`app_settings`, which is what keeps the secret out of the plan output, and the
same line keeps this out of it. The app registration itself survives, because
it lives in the tenant; only the secret has to be made again. See
"What this does not manage" for the two commands.

Check the endpoint rather than the resource name. It must read
`https://shop-ai.openai.azure.com/`, because both sample policies approve
exactly that one destination and the gateway writes the host it sent to. A
different host makes every report carry a destination deviation at high
priority.

After a rebuild this check is not optional. A purged subdomain is immediately
claimable by anybody across `*.openai.azure.com`, so if the rebuild did not get
`shop-ai` back, the name may now belong to a stranger, and a gateway still
pointed at the old endpoint would send prompt text and a bearer token to a host
somebody else owns.

## The App Service, and the one bill that runs on its own

The site is `https://dataflow-auditor.azurewebsites.net`. The plan is `B1`, and
it is **the only resource here that costs money whether or not anybody uses
it**: roughly thirteen euro a month, where the Azure OpenAI account is metered
per token and the storage costs cents. When the demo is over it is the thing
worth removing, and `terraform destroy` is how.

It is also **the one resource not in `germanywestcentral`**. This subscription
has an App Service instance quota of zero there, for `B1` and for the free tier
alike, so nothing can be created; `westeurope` has quota and works. No policy
rule reads this location, so no report changes, and `shop-ai` stays in Germany.
`docs/adr/ADR-0007-app-service-in-west-europe.md` records it, including how to
move back if the quota is ever granted.

## Tear down

```bash
terraform destroy
```

**The subdomain is the thing to understand here.** Deleting an Azure OpenAI
account soft-deletes it, and `shop-ai` stays reserved across all of
`*.openai.azure.com` until the account is purged or 48 hours pass
(learn.microsoft.com/azure/ai-services/recover-purge-resources). A rebuild
before that fails on the one name the demo cannot do without.

`versions.tf` therefore sets `purge_soft_delete_on_destroy = true` in the
provider's `features` block, so `terraform destroy` purges rather than leaving
the account soft-deleted. It is set explicitly rather than left to the
provider's default, because the whole point of this directory is a rebuild that
works on the day.

`stdataflowauditor` is globally unique too, across all of Azure Storage. It has
no soft-delete window holding it, so a rebuild reclaims it immediately in
practice, but a rebuild that fails on a name rather than on the subdomain is
the same class of problem with the same answer: change the name here and in
`docs/DEPLOYMENT.md`.

If a rebuild still fails on the subdomain, the account is sitting soft-deleted:

```bash
az cognitiveservices account list-deleted -o table
az cognitiveservices account purge -n shop-ai -g rg-dataflow-auditor -l germanywestcentral
```

## State

State lives in Azure Blob Storage, not on anybody's machine:

| | |
| --- | --- |
| Resource group | `rg-dataflow-auditor-tfstate` |
| Storage account | `stdataflowauditortfstate` |
| Container | `tfstate` |
| Blob | `dataflow-auditor.tfstate` |

**Those two resources sit outside `rg-dataflow-auditor` deliberately, and they
are not managed by Terraform.** The group they are outside of is exactly what
`terraform destroy` removes, so a state store inside it would delete its own
state halfway through a teardown; and a configuration that manages the store
holding its own state cannot bootstrap, because the first apply has nowhere to
write. They were created once with these commands:

```bash
az group create --name rg-dataflow-auditor-tfstate --location germanywestcentral
az storage account create --name stdataflowauditortfstate   --resource-group rg-dataflow-auditor-tfstate --location germanywestcentral   --sku Standard_LRS --kind StorageV2   --min-tls-version TLS1_2 --allow-blob-public-access false   --allow-shared-key-access false
az storage account blob-service-properties update   --account-name stdataflowauditortfstate --resource-group rg-dataflow-auditor-tfstate   --enable-versioning true --enable-delete-retention true --delete-retention-days 30
az role assignment create --assignee-object-id "$(az ad signed-in-user show --query id -o tsv)"   --assignee-principal-type User --role "Storage Blob Data Contributor"   --scope "/subscriptions/<sub>/resourceGroups/rg-dataflow-auditor-tfstate/providers/Microsoft.Storage/storageAccounts/stdataflowauditortfstate"
az storage container create --name tfstate   --account-name stdataflowauditortfstate --auth-mode login
```

Three of those settings are the point rather than decoration. **Shared key
access is off**, so the account has no key to leak and no connection string to
paste, which is what ADR-0004 asks for; that is also why the role assignment is
required before the container can be created, and why the backend sets
`use_azuread_auth = true`. **Versioning and 30 day soft delete are on**,
because the state file holds the mapping to every resource and, since
the provider reads them back, live storage account keys: a bad write with no
history means importing them all by hand.

Anybody running Terraform here needs `Storage Blob Data Contributor` on that
account. Without it `terraform init` fails on the backend, not on the
resources.

**After migrating, delete the local leftovers.** `terraform init
-migrate-state` leaves `infra/terraform.tfstate.backup` holding the whole old
state, keys included. Git ignores it, so it cannot be committed, but it has no
reason to stay on disk once `terraform state list` returns the resources
from the backend.

Losing the state does not lose the resources: the configuration can be pointed
back at them with `terraform import`, which is how this state was first built.
The resource IDs follow the pattern

```
/subscriptions/<sub>/resourceGroups/rg-dataflow-auditor
  .../providers/Microsoft.CognitiveServices/accounts/shop-ai
  .../accounts/shop-ai/deployments/chat
  .../providers/Microsoft.Storage/storageAccounts/stdataflowauditor
  .../storageAccounts/stdataflowauditor/blobServices/default/containers/events
  .../storageAccounts/stdataflowauditor/managementPolicies/default
  .../providers/Microsoft.ManagedIdentity/userAssignedIdentities/id-gateway
  .../providers/Microsoft.Consumption/budgets/budget-dataflow-auditor
```

and a role assignment imports by its own ID, which
`az role assignment list --assignee <principalId> --all --query "[].id"` prints.

**On Windows, export `MSYS_NO_PATHCONV=1` before any command that takes one of
these IDs.** Git Bash rewrites an argument beginning with `/` into a Windows
path, and the call then fails without naming the scope or the cause.

## What this does not manage

- **The Entra app registration the sign-in uses, and its secret.** Easy Auth
  itself is declared here, but the registration it points at is created once
  with `az`, like the state backend, because it lives in the tenant rather than
  in the resource group and so survives a `destroy`:

  ```bash
  az ad app create --display-name "dataflow-auditor" --sign-in-audience AzureADMyOrg     --web-redirect-uris "https://dataflow-auditor.azurewebsites.net/.auth/login/aad/callback"
  # Both of these are needed and az ad app create does neither. Without the
  # service principal the app is registered but not present in the tenant, and
  # without id token issuance the hybrid flow App Service uses
  # (response_type=code+id_token) is refused. Either one ends as a 401 after
  # the sign-in page, which is what happened the first time.
  az ad sp create --id <appId>
  az ad app update --id <appId> --enable-id-token-issuance true
  # then, without printing it anywhere:
  az ad app credential reset --id <appId> --years 1 --query password -o tsv
  az webapp config appsettings set -g rg-dataflow-auditor -n dataflow-auditor     --settings MICROSOFT_PROVIDER_AUTHENTICATION_SECRET="<that value>"
  ```

  Its App ID goes in `terraform.tfvars` as `auth_client_id`. The secret goes
  only into the App Service's settings, which is why `app_settings` is ignored
  in `main.tf`: otherwise every plan would offer to delete it and would print
  it.

  **Only the registration is once-and-for-all.** It lives in the tenant and
  survives a `destroy`, along with its service principal and its id-token
  setting; the secret lives on the App Service and does not. So after every
  rebuild, run the last two commands again: the value cannot be read back,
  because `credential reset` replaces it rather than showing the old one.

  **`terraform destroy` deletes more than this directory declares.** It removes
  `rg-dataflow-auditor`, and deleting a resource group takes everything inside
  it, including resources Terraform has never heard of. Anything created in
  that group by hand goes on teardown day without appearing in the plan.
- **The `created-on` tag.** Something outside Terraform writes it on every
  resource created in this subscription: all eight resource groups carry one,
  including several created months before this directory existed, and the only
  policy assignment visible at subscription scope is `ASC Default`, which is
  not a tagging policy. So the five resources that carry tags ignore changes to
  them. Without that, every apply would strip a tag and whatever writes it
  would put it straight back.

## What is not verified

- **No full destroy and rebuild has been run.** The configuration was imported
  onto the resources that already existed and `terraform plan` reports no
  changes, which is the proof that it describes them correctly. That a
  `destroy` followed by an `apply` returns the same resources, subdomain
  included, is reasoned from the provider's documented purge behaviour and has
  not been observed.
- **Nothing is pending.** The storage account was created by hand at the Azure
  default `min_tls_version` of `TLS1_0`; `terraform apply` moved it to `TLS1_2`
  on 2026-12-08 and `terraform plan` now reports no changes. For anybody other
  than the owner it still reports one, because `budget_contact_emails` is their
  own address and not the one the live budget carries.
- **No inference call has been made.** The deployment reports `Succeeded`; that
  it answers is not observed.
- **The live budget stops evaluating on 2027-12-01.** It was created by hand
  with that end date, and `time_period` is ignored after create, so `plan` will
  never report it. The first `destroy` and `apply` recreates the budget with a
  fresh ten year window and closes this; until then the backstop has an expiry
  nothing watches.
- **Nothing watches for the model version moving.** The deployment carries
  `OnceNewDefaultVersionAvailable`, so Azure can move `gpt-5.4-mini` off the
  `2026-03-17` that ADR-0004 pins. If it does, `plan` starts reporting a
  difference nobody made and a rebuild may ask for a version no longer offered.
  `NoAutoUpgrade` would close it and is a change to live state, so it is not
  made here.
