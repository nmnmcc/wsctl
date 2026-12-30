# @nmnmcc/wsctl-azure-blob

Keeps files and backups of wsctl in containers of [Azure Blob Storage](https://azure.microsoft.com/products/storage/blobs).

## Settings

- **Address of the Blob service**: as the portal of Azure shows it at the storage account under "Endpoints", such as
  `https://example.blob.core.windows.net`.
- **Storage account** and **Account key**: from "Access keys" of the storage account.
- **Container** and **Name prefix**: where the files lie. With a prefix such as `wsctl/`, the container can hold other things
  too.

## At Azure

1. Make a storage account of the kind "Standard general-purpose v2". Its access by keys has to be on.
2. Make a container without anonymous access.
