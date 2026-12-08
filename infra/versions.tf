terraform {
  required_version = ">= 1.9"

  # State lives outside rg-dataflow-auditor on purpose: that group is exactly
  # what terraform destroy removes, so a state store inside it would delete its
  # own state halfway through the one operation this directory exists for.
  # These two resources are created with az and are deliberately not managed
  # here; README.md has the commands. A backend block cannot take variables, so
  # the names are written out.
  #
  # use_azuread_auth is not a preference. The backend account has shared key
  # access disabled, so there is no key to fall back on.
  backend "azurerm" {
    resource_group_name  = "rg-dataflow-auditor-tfstate"
    storage_account_name = "stdataflowauditortfstate"
    container_name       = "tfstate"
    key                  = "dataflow-auditor.tfstate"
    use_azuread_auth     = true
  }

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

provider "azurerm" {
  subscription_id = var.subscription_id

  features {
    cognitive_account {
      purge_soft_delete_on_destroy = true
    }
  }
}
