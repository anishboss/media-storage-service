# Feature 13: Cursor-Based Pagination, Virtual Folder Navigation & S3 Object Browsing

## Overview

Feature 13 adds high-throughput **cursor-based pagination**, **hierarchical virtual folder navigation**, and **server-side query filters** to `@dianomax/media-storage-service`.

In enterprise object storage architectures, buckets frequently store hundreds of thousands or millions of media assets. Unpaginated queries can cause memory exhaustion, slow response latencies, and dropped packets. By integrating native S3/MinIO `ListObjectsV2Command` continuation tokens, delimiter path trees, and server-side filtering, this feature provides seamless scalability for massive object stores.

---

## Key Capabilities

1. **Stateful Cursor Pagination**:
   - Implements S3 `ContinuationToken` and `NextContinuationToken` for resilient O(1) pagination without offset-based performance degradation.
   - Configurable page size via `limit` (or `maxKeys`), defaulting to 25 items (maximum 1,000 per S3 specification).
   - Provides `hasMore` boolean indicator for infinite scroll or paginated UIs.

2. **Virtual Folder & Delimiter Path Traversal**:
   - Leverages S3's native `Delimiter: '/'` to partition flat key spaces into navigable hierarchical directory trees (`CommonPrefixes`).
   - Distinguishes between files located in the current directory level and nested subfolders.
   - Includes dedicated folder discovery API: `GET /api/media/folders`.

3. **Server-Side Search & Multi-Field Sorting**:
   - Supports query filtering by `category`, `prefix`, and keyword `search`.
   - Dynamic sorting by `lastModified` (date), `size` (bytes), and `key` (alphabetical) in `asc` or `desc` order.

4. **100% Backward Compatibility**:
   - Preserves existing `data`, `count`, `success`, and `filter` fields in responses.
   - Augments responses with optional `folders` array and `pagination` metadata object.

5. **Interactive Web Test Console Enhancements**:
   - Real-time directory path breadcrumbs (`Root > images > ...`) with one-click folder navigation.
   - Subfolder badges (`📁 subfolder/`) for instant drill-down.
   - Pagination controls with page size selector (10, 25, 50, 100), page number display, and Next/Previous navigation.

---

## API Reference

### 1. Paginated Media Listing (`GET /api/media`)

#### Query Parameters:

| Parameter           | Type     | Default          | Description                                                                |
| ------------------- | -------- | ---------------- | -------------------------------------------------------------------------- |
| `limit` / `maxKeys` | `number` | `25`             | Number of objects to return per page (1 to 1000).                          |
| `continuationToken` | `string` | `undefined`      | S3 opaque cursor token for the next page.                                  |
| `prefix`            | `string` | `undefined`      | Filter objects under this key prefix (e.g. `documents/2026/`).             |
| `delimiter`         | `string` | `undefined`      | Path delimiter for virtual folder grouping (typically `/`).                |
| `category`          | `string` | `undefined`      | Media category filter (`images`, `videos`, `documents`, `audio`, `files`). |
| `search`            | `string` | `undefined`      | Keyword search against object keys.                                        |
| `sortBy`            | `string` | `'lastModified'` | Sort field: `'lastModified'`, `'size'`, or `'key'`.                        |
| `sortOrder`         | `string` | `'desc'`         | Sort direction: `'asc'` or `'desc'`.                                       |

#### Response (`200 OK`):

```json
{
  "success": true,
  "count": 25,
  "filter": "images",
  "prefix": "images/",
  "folders": [
    {
      "prefix": "images/avatars/",
      "name": "avatars"
    },
    {
      "prefix": "images/thumbnails/",
      "name": "thumbnails"
    }
  ],
  "pagination": {
    "limit": 25,
    "hasMore": true,
    "continuationToken": null,
    "nextContinuationToken": "1uX983kLsm9...",
    "totalCount": 25
  },
  "data": [
    {
      "key": "images/1795507085667-banner.png",
      "size": 1542310,
      "formattedSize": "1.47 MB",
      "lastModified": "2026-11-27T10:18:05.000Z",
      "category": "images",
      "viewUrl": "/api/media/images%2F1795507085667-banner.png/view",
      "downloadUrl": "/api/media/images%2F1795507085667-banner.png/download",
      "presignedUrlEndpoint": "/api/media/images%2F1795507085667-banner.png/presigned-url"
    }
  ]
}
```

---

### 2. Folder Explorer API (`GET /api/media/folders`)

Returns all virtual subfolder directories under a given prefix.

#### Query Parameters:

- `prefix` (optional): Parent folder path (e.g. `documents/`). Omit for root folders.

#### Response (`200 OK`):

```json
{
  "success": true,
  "currentPrefix": "documents/",
  "count": 2,
  "data": [
    {
      "prefix": "documents/invoices/",
      "name": "invoices"
    },
    {
      "prefix": "documents/contracts/",
      "name": "contracts"
    }
  ]
}
```

---

## TypeScript SDK Usage

```typescript
import { createStorageClient } from '@dianomax/media-storage-service';

const storage = createStorageClient();

// 1. Fetch paginated objects with continuation token
const firstPage = await storage.listPaginated({
  limit: 20,
  category: 'images',
  sortBy: 'lastModified',
  sortOrder: 'desc',
});

console.log(`Loaded ${firstPage.items.length} items`);
if (firstPage.hasMore && firstPage.nextContinuationToken) {
  // Fetch next page
  const secondPage = await storage.listPaginated({
    limit: 20,
    category: 'images',
    continuationToken: firstPage.nextContinuationToken,
  });
}

// 2. Discover virtual subfolders
const folders = await storage.getFolders('documents/');
folders.forEach((folder) => {
  console.log(`Found folder: ${folder.name} (${folder.prefix})`);
});
```
