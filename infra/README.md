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

**On a second machine, where the resources already exist**, stop after
`terraform init`: an `apply` from empty state tries to create what is already
there and fails. Read the State section below and import first.

## Build

```bash
terraform plan     # read it
terraform apply
terraform output   # the endpoint and the two client IDs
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

State is a local file, ignored by git. It holds every value the provider read
back, which is why it is not committed, and losing it does not lose the
resources: the configuration can be pointed back at them with `terraform
import`, which is how this state was first built. The resource IDs follow the
pattern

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
- **One deliberate difference remains.** The storage account was created by
  hand with `min_tls_version` at the Azure default of `TLS1_0`; this
  configuration says `TLS1_2`. Until somebody applies it, `terraform plan`
  shows that one change. A rebuilt account gets `TLS1_2` from the start.
- **No inference call has been made.** The deployment reports `Succeeded`; that
  it answers is not observed.
