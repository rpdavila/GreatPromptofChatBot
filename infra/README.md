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

`terraform.tfvars` is not committed. It holds the subscription ID and the
address the budget alert emails, neither of which belongs in the repository.

**There is nothing extra to do on a second machine.** State is shared, so
`terraform init` attaches to the state that already describes the fourteen
resources; it does not start empty and nothing needs importing. What `init`
does need is `Storage Blob Data Contributor` on `stdataflowauditortfstate`,
without which it fails on the backend rather than on the resources. The import
route is for losing the state, and it is under State below.

`terraform plan` is the right first command on any machine. For somebody other
than the owner it reports two differences rather than one: the TLS floor, and
the budget notification, because `budget_contact_emails` is their address and
not the one the budget currently carries.

## Build

```bash
terraform plan     # read it
terraform apply
terraform output   # the endpoint, the two client IDs, and the names parts B to D need
```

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
because the state file holds the mapping to all fourteen resources and, since
the provider reads them back, live storage account keys: a bad write with no
history means importing fourteen resources by hand.

Anybody running Terraform here needs `Storage Blob Data Contributor` on that
account. Without it `terraform init` fails on the backend, not on the
resources.

**After migrating, delete the local leftovers.** `terraform init
-migrate-state` leaves `infra/terraform.tfstate.backup` holding the whole old
state, keys included. Git ignores it, so it cannot be committed, but it has no
reason to stay on disk once `terraform state list` returns the fourteen
resources from the backend.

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

- **The App Service and its built-in authentication.** Part B's endpoints do
  not exist yet, so there is nothing to deploy to them. ADR-0004 decides both;
  they belong here once there is an application to put on them.

  **Until they are declared here, `terraform destroy` still deletes them.** It
  removes `rg-dataflow-auditor`, and deleting a resource group takes everything
  inside it, including resources Terraform has never heard of. Anything created
  in that group by hand goes on teardown day without appearing in the plan.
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
  changes beyond the one in the next line, which is the proof that it describes
  them correctly. That a `destroy` followed by an `apply` returns the same
  resources, subdomain included, is reasoned from the provider's documented
  purge behaviour and has not been observed.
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
  `2026-03-17` that ADR-0004 pins. If it does, `plan` grows a second difference
  and a rebuild may ask for a version no longer offered. `NoAutoUpgrade` would
  close it and is a change to live state, so it is not made here.
