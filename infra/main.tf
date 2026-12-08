# The demo's Azure resources. Every decision here is
# docs/adr/ADR-0004-azure-demo-decisions.md; this file only carries it out.
# The App Service and its built-in authentication are deliberately absent:
# part B's endpoints do not exist yet, so there is nothing to deploy to them.

resource "azurerm_resource_group" "main" {
  name     = "rg-dataflow-auditor"
  location = "germanywestcentral"

  # Something outside Terraform writes a created-on tag here: see README.md.
  lifecycle {
    ignore_changes = [tags]
  }
}

# The endpoint host, not the resource name, is what both sample policies
# approve. custom_subdomain_name is what decides it.
resource "azurerm_cognitive_account" "openai" {
  name                  = "shop-ai"
  resource_group_name   = azurerm_resource_group.main.name
  location              = azurerm_resource_group.main.location
  kind                  = "OpenAI"
  sku_name              = "S0"
  custom_subdomain_name = "shop-ai"

  # Something outside Terraform writes a created-on tag here: see README.md.
  lifecycle {
    ignore_changes = [tags]
  }
}

# GlobalStandard is deliberate: it makes the strict policy report a deployment
# type deviation and the relaxed policy not, which is the demo's "the report
# differs with no code change".
resource "azurerm_cognitive_deployment" "chat" {
  name                 = "chat"
  cognitive_account_id = azurerm_cognitive_account.openai.id

  # Written out at the value the live deployment already has, so it is visible
  # rather than inherited. It is in tension with the pinned version below, and
  # knowingly so: Azure may move gpt-5.4-mini off 2026-03-17, at which point
  # plan starts reporting a difference nobody made and a rebuild could fail on
  # a version no longer offered. Setting NoAutoUpgrade would close that, and
  # would also be a change to live state, so it is a decision for the owner
  # and not a default
  # chosen here. ADR-0004 pins the version; nothing yet watches for the move.
  version_upgrade_option = "OnceNewDefaultVersionAvailable"

  model {
    format  = "OpenAI"
    name    = "gpt-5.4-mini"
    version = "2026-03-17"
  }

  sku {
    name = "GlobalStandard"
    # Tokens per minute in thousands. The low quota ADR-0004 asks for: it caps
    # the rate, not the total, so the budget below is what catches a runaway.
    capacity = 10
  }
}

resource "azurerm_storage_account" "logs" {
  name                     = "stdataflowauditor"
  resource_group_name      = azurerm_resource_group.main.name
  location                 = azurerm_resource_group.main.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  account_kind             = "StorageV2"

  # allow_nested_items_to_be_public is the one that matters: the provider
  # defaults it to true, so without this line blobs in an account whose whole
  # job is holding an audit log could be made public. min_tls_version matches
  # the provider's own default and is written out because the account was
  # created by hand at the Azure default of TLS1_0 and had to be moved off it;
  # applied 2026-12-08.
  allow_nested_items_to_be_public = false
  min_tls_version                 = "TLS1_2"

  # Something outside Terraform writes a created-on tag here: see README.md.
  lifecycle {
    ignore_changes = [tags]
  }
}

resource "azurerm_storage_container" "events" {
  name               = "events"
  storage_account_id = azurerm_storage_account.logs.id
}

# This rule has to exist. With no management policy at all the retention check
# has nothing to read and lands as "could not run" in both reports, in front of
# the audience. 180 sits between the strict policy's 90 and the relaxed
# policy's 365, so the strict report carries a retention deviation and the
# relaxed one does not.
resource "azurerm_storage_management_policy" "retention" {
  storage_account_id = azurerm_storage_account.logs.id

  rule {
    name    = "delete-event-log-after-180-days"
    enabled = true

    filters {
      prefix_match = ["${azurerm_storage_container.events.name}/"]
      blob_types   = ["blockBlob"]
    }

    actions {
      base_blob {
        delete_after_days_since_modification_greater_than = 180
      }
    }
  }
}

# Two identities, not one. With one shared identity "the auditor only reads" is
# a promise in prose; with two it is a role assignment, because the auditor
# identity holds no write role on anything.
resource "azurerm_user_assigned_identity" "gateway" {
  name                = "id-gateway"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location

  # Something outside Terraform writes a created-on tag here: see README.md.
  lifecycle {
    ignore_changes = [tags]
  }
}

resource "azurerm_user_assigned_identity" "auditor" {
  name                = "id-auditor"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location

  # Something outside Terraform writes a created-on tag here: see README.md.
  lifecycle {
    ignore_changes = [tags]
  }
}

locals {
  budget_start_date = "${formatdate("YYYY-MM", timestamp())}-01T00:00:00Z"
}

locals {
  # ADR-0004's table. The auditor's Reader covers two scopes, so four rows
  # become five assignments.
  #
  # Reader is not optional: part D's two checks are management-plane reads
  # (deployments/read and managementPolicies/read), and no data-plane role
  # grants them. Reader is also the ceiling, because listKeys is an action
  # rather than a read, so the auditor cannot obtain storage account keys.
  role_assignments = {
    gateway_openai = {
      principal_id = azurerm_user_assigned_identity.gateway.principal_id
      role         = "Cognitive Services OpenAI User"
      scope        = azurerm_cognitive_account.openai.id
    }
    gateway_blob_write = {
      principal_id = azurerm_user_assigned_identity.gateway.principal_id
      role         = "Storage Blob Data Contributor"
      scope        = azurerm_storage_account.logs.id
    }
    auditor_blob_read = {
      principal_id = azurerm_user_assigned_identity.auditor.principal_id
      role         = "Storage Blob Data Reader"
      scope        = azurerm_storage_account.logs.id
    }
    auditor_openai_read = {
      principal_id = azurerm_user_assigned_identity.auditor.principal_id
      role         = "Reader"
      scope        = azurerm_cognitive_account.openai.id
    }
    auditor_storage_read = {
      principal_id = azurerm_user_assigned_identity.auditor.principal_id
      role         = "Reader"
      scope        = azurerm_storage_account.logs.id
    }
  }
}

resource "azurerm_role_assignment" "main" {
  for_each = local.role_assignments

  principal_id         = each.value.principal_id
  principal_type       = "ServicePrincipal"
  role_definition_name = each.value.role
  scope                = each.value.scope
}

# The backstop after the fact. The deployment's low quota caps the rate; this
# catches the total.
resource "azurerm_consumption_budget_resource_group" "main" {
  name              = "budget-dataflow-auditor"
  resource_group_id = azurerm_resource_group.main.id
  amount            = 20
  time_grain        = "Monthly"

  # Computed, never a stored default. Azure requires the start date to be the
  # first of a month and refuses one in the past beyond the current timegrain
  # period, so a date written down today stops being valid the moment the month
  # turns: a rebuild in any later month would create thirteen resources and
  # then fail on this one. Microsoft's own Bicep module defaults it the same
  # way, to the first of the current month at deploy time.
  # end_date is left out on purpose: the provider sets it to ten years after
  # the start date, which is further out than anything worth computing here.
  time_period {
    start_date = local.budget_start_date
  }

  # time_period is computed from the clock, so it differs on every plan.
  # Ignoring it keeps that from showing as a permanent change; the dates only
  # ever matter at create time.
  lifecycle {
    ignore_changes = [time_period]
  }

  notification {
    enabled        = true
    operator       = "GreaterThan"
    threshold      = 80
    threshold_type = "Actual"
    contact_emails = var.budget_contact_emails
  }

  notification {
    enabled        = true
    operator       = "GreaterThan"
    threshold      = 100
    threshold_type = "Actual"
    contact_emails = var.budget_contact_emails
  }
}

# The host ADR-0004 chose: one App Service, Linux, Node, serving the built page
# and both endpoints from a single process, so there is one resource, one URL
# and one deploy.
resource "azurerm_service_plan" "app" {
  name                = "plan-dataflow-auditor"
  resource_group_name = azurerm_resource_group.main.name
  os_type             = "Linux"

  # The one resource not in germanywestcentral, and not by preference: this
  # subscription has an App Service instance quota of zero there, for B1 and
  # for F1 alike, so nothing can be created. The same request in westeurope
  # succeeds. ADR-0007 records it, including that no policy rule reads this
  # location, so no report changes. shop-ai stays in Germany, which is what the
  # data_zone_eu label rests on.
  location = "westeurope"

  # B1 rather than the free tier, and the reason is the failure mode, not the
  # features. F1 allows 60 CPU minutes and 165 MB of traffic a day, and when
  # either runs out Azure stops the app and answers every request with 403
  # until midnight UTC. For a demo several people are clicking through, that is
  # a site that dies mid-session with no way to bring it back. B1 also has
  # Always On, so the first visitor after a quiet spell does not wait for a
  # cold start. It is the one resource here that bills whether or not anybody
  # uses it: see README.md.
  sku_name = "B1"

  lifecycle {
    ignore_changes = [tags]
  }
}

resource "azurerm_linux_web_app" "app" {
  # Global across azurewebsites.net, so it is checked before it is created.
  name                = "dataflow-auditor"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_service_plan.app.location
  service_plan_id     = azurerm_service_plan.app.id
  https_only          = true

  # Both identities, because one App Service carries both and each module asks
  # for its own by client ID. ADR-0004: a credential built without naming one
  # falls back to AZURE_CLIENT_ID, and the auditor would borrow the gateway's
  # write access to the log it audits.
  identity {
    type = "UserAssigned"
    identity_ids = [
      azurerm_user_assigned_identity.gateway.id,
      azurerm_user_assigned_identity.auditor.id,
    ]
  }

  site_config {
    always_on           = true
    app_command_line    = "npm start"
    ftps_state          = "Disabled"
    minimum_tls_version = "1.2"

    application_stack {
      node_version = "22-lts"
    }
  }

  # ADR-0004's sign-in: require authentication, Microsoft Entra, issuer tenant
  # only. A stranger with the link gets a sign-in page and never reaches the
  # app. No application code is involved; App Service does it in front of the
  # process.
  auth_settings_v2 {
    auth_enabled           = true
    require_authentication = true
    unauthenticated_action = "RedirectToLoginPage"
    default_provider       = "azureactivedirectory"

    active_directory_v2 {
      client_id = var.auth_client_id
      # The issuer names one tenant, which is what makes this tenant-only.
      tenant_auth_endpoint = "https://login.microsoftonline.com/${var.tenant_id}/v2.0"
      # The name of an app setting, never a value: the secret itself is set on
      # the App Service and is not written here or into this repository.
      client_secret_setting_name = "MICROSOFT_PROVIDER_AUTHENTICATION_SECRET"
    }

    login {}
  }

  # No app_settings are declared. The names the parts read their configuration
  # from are a seam between part B and part D, and ADR-0004 says they are
  # agreed with Step 0's contract rather than invented by whoever writes the
  # file first. Part B adds them when it needs them.
  #
  # app_settings is ignored because the sign-in secret lives there, set outside
  # Terraform. Without this, every plan would offer to delete it, and the value
  # would be printed in the plan.
  lifecycle {
    ignore_changes = [tags, app_settings]
  }
}
