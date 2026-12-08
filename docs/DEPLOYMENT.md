# Putting a project online

> **Audience:** the agent, and the person it works with.
> **Load this when:** the person decides their project should run somewhere other
> than their own machine. Until then nothing here applies.

## Local first

Every project made from this template starts local: the app runs on the person's
machine and secrets live only in `.env`. A local project reviews and merges into
`main` on that machine; a project on GitHub adds pull requests and CI
(`AGENTS.md` section 3). Neither needs a server, staging or a deploy pipeline,
and that is a complete way to work, not a stage to rush through.

Never connect a host, create cloud resources, add a remote or deploy unless the
person asked for it. Each of those is their decision, made when they want it.

## Going online: the rules that do not depend on the host

1. **The person chooses the host.** Ask which one they want; if they have none in
   mind, offer two or three that fit the app (a static page, a server, a database)
   with a recommendation. Read the host's current documentation before every step
   (`rules/facts-only.md`); do not work from memory.
2. **A project people rely on gets a staging environment before production.** The
   same code is deployed first to a place nobody depends on, with its own secrets
   and its own data, never the production database. A change reaches production
   only after it was seen working there.
3. **Secrets live in the host's settings**, separately for staging and
   production, never in the repository and never in what gets uploaded: a host
   that deploys a local folder from its CLI is told to leave out everything git
   leaves out (`rules/secrets.md`).
4. **Production changes only on the person's explicit "go".**
5. **After a deploy, check what is actually running**: the address responds, and
   it serves the version you meant to ship (`rules/what-checks-prove.md`).

A project online usually also lives on GitHub, so pull requests get the CI checks
in `.github/workflows/ci.yml` (`AGENTS.md` section 3).

## Option: Vercel

Vercel builds the production branch (usually `main`) as Production, and every
push to any other branch as a separate Preview deployment with its own address.
Environment variables are set per environment (Production, Preview,
Development), so Preview can serve as staging: give Preview its own secrets and
its own data. Source: vercel.com/docs/environment-variables.

First-time setup, run by the agent: `npx vercel login` (the person confirms the
sign-in in the browser), then `npx vercel link`. After that it depends on the
project kind (`AGENTS.md` section 3):

- **Local project** (no `origin` of their own): nothing is connected to git, and
  the CLI uploads the folder itself. Before the first upload, copy `.gitignore`
  to `.vercelignore` and keep the two in step: what never goes into git (`.env`,
  test reports, logs, local agent settings) never goes to the host either.
  Vercel skips only a fixed list by default, which has `.env.local` but not a
  plain `.env` (vercel.com/docs/deployments/build-features). The secrets go into
  the project's environment variables instead. The first deployment of a new
  project is Production even without `--prod`
  (vercel.com/docs/projects/deploy-from-cli), so the first `npx vercel deploy`
  needs the person's production "go"; after that `npx vercel deploy` makes a
  Preview and `npx vercel deploy --prod` Production. Never run
  `vercel git connect` here: it takes the repository from the local git config,
  which would be the template's.
- **Project on GitHub**: `npx vercel git connect` connects their own repository,
  and from then on every push builds. `docs/LAB.md` Stage 0, Steps 3 and 4 walk
  through this on a worked example.

## Option: Azure

**These resources are managed by Terraform in `infra/` now.** Change them there,
not with the commands below: `infra/README.md` is the live procedure, and this
section is the record of how they were built the first time, kept because
ADR-0004 and this file's own "Other hosts" rule ask for it. Running these
commands again against a subscription that already has them creates a second
set, or a set that `terraform plan` then wants to destroy.

The decisions behind every resource below are
`docs/adr/ADR-0004-azure-demo-decisions.md`. This section is only the procedure,
written after it ran on 2026-12-08 against subscription
`Rafael Pietri-Davila - Sub` with Azure CLI 2.87.0. The App Service and its
built-in authentication are not here because they were not created: part B's
endpoints do not exist yet, so there is nothing to deploy to them.

Everything sits in one resource group, `rg-dataflow-auditor`, in
`germanywestcentral`.

### Check first, create second

Three read-only checks decide whether the rest is possible, and the first one
does not improve by waiting:

```bash
az rest --method post \
  --url "https://management.azure.com/subscriptions/<sub>/providers/Microsoft.CognitiveServices/checkDomainAvailability?api-version=2025-06-01" \
  --body '{"subdomainName":"shop-ai","type":"Microsoft.CognitiveServices/accounts","kind":"OpenAI"}'
az cognitiveservices model list -l germanywestcentral \
  --query "[?model.name=='gpt-5.4-mini'].{ver:model.version,life:model.lifecycleStatus,skus:join(', ',model.skus[].name)}" -o table
az cognitiveservices usage list -l germanywestcentral \
  --query "[?contains(name.value,'GlobalStandard')].{name:name.value,current:currentValue,limit:limit}" -o table
```

`az cognitiveservices check-domain-availability` does not exist in CLI 2.87.0;
the REST call above is what works. The subdomain is global across
`*.openai.azure.com`, so somebody else can be holding it. Reading the model list
from the subscription rather than from the documentation also answers the
Deprecated question ADR-0004 raises, because a model this subscription may not
deploy does not appear in its own list.

### The resources

```bash
az group create --name rg-dataflow-auditor --location germanywestcentral

az cognitiveservices account create --name shop-ai --resource-group rg-dataflow-auditor \
  --location germanywestcentral --kind OpenAI --sku S0 --custom-domain shop-ai --yes

az cognitiveservices account deployment create --name shop-ai --resource-group rg-dataflow-auditor \
  --deployment-name chat --model-name gpt-5.4-mini --model-version 2026-03-17 \
  --model-format OpenAI --sku-name GlobalStandard --sku-capacity 10

az storage account create --name stdataflowauditor --resource-group rg-dataflow-auditor \
  --location germanywestcentral --sku Standard_LRS --kind StorageV2
az storage container create --name events --account-name stdataflowauditor --auth-mode login
az storage account management-policy create --account-name stdataflowauditor \
  --resource-group rg-dataflow-auditor --policy lifecycle.json

az identity create --name id-gateway --resource-group rg-dataflow-auditor --location germanywestcentral
az identity create --name id-auditor --resource-group rg-dataflow-auditor --location germanywestcentral
```

`--custom-domain` is what decides the endpoint host, not `--name`. Check the
result on the endpoint:

```bash
az cognitiveservices account show --name shop-ai --resource-group rg-dataflow-auditor \
  --query properties.endpoint -o tsv     # https://shop-ai.openai.azure.com/
```

Both sample policies approve exactly that one host, so a different endpoint
makes every report carry a destination deviation at high priority.

`--sku-capacity 10` is ten thousand tokens per minute, the low quota ADR-0004
asks for. The subscription's limit for this model is 1000 units.

`lifecycle.json` is the 180-day rule. It has to exist: with no rule at all the
retention check has nothing to read and lands as "could not run" in both
reports. 180 sits between the strict policy's 90 and the relaxed policy's 365,
so the strict report carries a retention deviation and the relaxed one does not.

```json
{ "rules": [ { "enabled": true, "name": "delete-event-log-after-180-days", "type": "Lifecycle",
  "definition": {
    "actions": { "baseBlob": { "delete": { "daysAfterModificationGreaterThan": 180 } } },
    "filters": { "blobTypes": [ "blockBlob" ], "prefixMatch": [ "events/" ] } } } ] }
```

Part D reads it back at
`policy.rules[].definition.actions.baseBlob.delete.daysAfterModificationGreaterThan`.

### The role assignments

Five assignments for the four rows of ADR-0004's table: the auditor's `Reader`
covers two scopes. Use the identities' **principal** IDs, which
`az identity create` returns as `principalId`, not `clientId`.

| Identity | Role | Scope |
| --- | --- | --- |
| id-gateway | Cognitive Services OpenAI User | shop-ai |
| id-gateway | Storage Blob Data Contributor | stdataflowauditor |
| id-auditor | Storage Blob Data Reader | stdataflowauditor |
| id-auditor | Reader | shop-ai |
| id-auditor | Reader | stdataflowauditor |

```bash
az role assignment create --assignee-object-id <principalId> --assignee-principal-type ServicePrincipal \
  --role "Storage Blob Data Reader" --scope "/subscriptions/<sub>/resourceGroups/rg-dataflow-auditor/providers/Microsoft.Storage/storageAccounts/stdataflowauditor"
```

**On Windows, export `MSYS_NO_PATHCONV=1` first.** Git Bash rewrites an argument
that starts with `/` into a Windows path, so every `--scope` arrives mangled and
all five calls fail with `MissingSubscription`, which names neither the scope nor
the cause.

Check the result per identity rather than trusting the five exit codes, because
this is the mechanism that holds the brief's "the auditor only reads":

```bash
az role assignment list --assignee <principalId> --all --query "[].{role:roleDefinitionName,scope:scope}" -o tsv
```

The auditor must come back with read roles only. `Reader` is required and not
optional: part D's two checks are management-plane reads, which neither
`Storage Blob Data Reader` nor any data-plane role grants.

### The budget

A monthly budget on the resource group, alerting at 80 and 100 percent of
actual spend. `az consumption budget create` is deprecated; this is the REST
call that worked, with the body in `budget.json`:

```bash
az rest --method put \
  --url "https://management.azure.com/subscriptions/<sub>/resourceGroups/rg-dataflow-auditor/providers/Microsoft.Consumption/budgets/budget-dataflow-auditor?api-version=2024-08-01" \
  --body @budget.json
```

`startDate` must be the first day of a month. `budget.json`:

```json
{ "properties": {
    "category": "Cost", "amount": 20, "timeGrain": "Monthly",
    "timePeriod": { "startDate": "2026-12-01T00:00:00Z", "endDate": "2027-12-01T00:00:00Z" },
    "notifications": {
      "actual-80-percent":  { "enabled": true, "operator": "GreaterThan", "threshold": 80,
                              "thresholdType": "Actual", "contactEmails": [ "<you@example.com>" ] },
      "actual-100-percent": { "enabled": true, "operator": "GreaterThan", "threshold": 100,
                              "thresholdType": "Actual", "contactEmails": [ "<you@example.com>" ] } } } }
```

### Deploying the app

What ran on 2026-12-08, after `infra/` created the App Service and its sign-in.
The package carries no `node_modules`: `dist-server/main.js` is bundled and
imports only Node built-ins, so App Service is told not to build.

```bash
npm run build          # writes dist/ (the page) and dist-server/ (the server)
# zip package.json, dist/ and dist-server/ with those paths at the zip root
az webapp config appsettings set -g rg-dataflow-auditor -n dataflow-auditor   --settings SCM_DO_BUILD_DURING_DEPLOYMENT=false
az webapp deploy --resource-group rg-dataflow-auditor --name dataflow-auditor   --src-path app.zip --type zip
```

**`az webapp deploy` reported failure and the deploy had in fact worked.** It
waits ten minutes for the site to start, and the first cold start took longer
than that, so the command printed "Deployment failed because the site failed to
start within 10 mins" while the container came up a minute later. Check the
site before believing the command:

```bash
az webapp log startup show -n dataflow-auditor -g rg-dataflow-auditor
curl -s -o /dev/null -w '%{http_code}
' https://dataflow-auditor.azurewebsites.net/
```

The log's own `outcome` field says `success`, and the stream carries
`node dist-server/main.js` then `listening on 8080`.

**A new app registration needs two commands `az ad app create` does not run.**
Without `az ad sp create --id <appId>` the application exists in the directory
but not as something the tenant can sign in to, and without
`az ad app update --id <appId> --enable-id-token-issuance true` the
`response_type=code+id_token` flow App Service uses is refused. Either one ends
as a 401 after the sign-in page. `infra/README.md` has the full sequence.

**Checking the sign-in needs two requests, not one.** An anonymous request
answers `401` with no body, which looks like a failure and is the sign-in
working. Only a request that looks like a browser gets the redirect:

```bash
curl -s -o /dev/null -w '%{http_code} %{redirect_url}
'   -H 'Accept: text/html' https://dataflow-auditor.azurewebsites.net/
# 302 https://login.microsoftonline.com/<tenant>/oauth2/v2.0/authorize?...
```

### What is not done

- **The site is not exercised beyond the sign-in.** Signing in works, confirmed
  by a person in a browser on 2026-12-08, but nobody has used the chat or run
  an audit on the deployed site, and the gateway there is still the stand-in.
- **No inference call has been made.** The deployment reports `Succeeded`; that
  it answers is not yet observed. ADR-0004 puts that probe behind
  `describe.runIf(...)`, run by a person before the demo.
- **`.env.example` is still missing**, deliberately: ADR-0004 places it with the
  first code that reads an environment variable. The IDs the identities were
  given are read back with `az identity show`, so nothing has to be written
  down now.

## Other hosts

The rules above stay the same. Read the host's documentation, agree the steps
with the person, and once a step has worked, write it here under the host's own
heading, so the next session does not have to rediscover it.
