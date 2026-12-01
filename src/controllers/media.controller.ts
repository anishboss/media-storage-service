import { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { IStorageService } from '../storage/storage.interface.js';
import { StorageFactory } from '../storage/storage.factory.js';
import { generateStorageKey, detectCategory, MediaCategory } from '../utils/media-type.util.js';

export class MediaController {
  private customStorageService?: IStorageService;

  constructor(storageService?: IStorageService) {
    this.customStorageService = storageService;
  }

  private get service(): IStorageService {
    return this.customStorageService || StorageFactory.getStorageService();
  }

  private static get defaultService(): IStorageService {
    return StorageFactory.getStorageService();
  }

  private static getParamKey(req: Request): string {
    const rawKey = req.params.key;
    const keyStr = Array.isArray(rawKey) ? rawKey[0] : (rawKey as string);
    return decodeURIComponent(keyStr);
  }

  /**
   * 1. Direct Server Upload
   */
  public uploadDirect = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ success: false, message: 'No file provided' });
      return;
    }

    const preferredCategory = req.body.category as MediaCategory | undefined;
    const { key, category, contentType } = generateStorageKey(
      file.originalname,
      file.mimetype,
      preferredCategory
    );

    try {
      const fileStream = fs.createReadStream(file.path);

      const result = await this.service.upload({
        key,
        body: fileStream,
        contentType,
        contentLength: file.size,
        metadata: {
          originalName: file.originalname,
          category,
          uploadedAt: new Date().toISOString(),
        },
      });

      await fs.promises.unlink(file.path).catch(() => {});
      const encodedKey = encodeURIComponent(result.key);

      res.status(201).json({
        success: true,
        message: `${category.slice(0, -1).toUpperCase()} uploaded successfully`,
        data: {
          key: result.key,
          bucket: result.bucket,
          category,
          size: file.size,
          contentType,
          originalName: file.originalname,
          viewUrl: `/api/media/${encodedKey}/view`,
          downloadUrl: `/api/media/${encodedKey}/download`,
          presignedUrlEndpoint: `/api/media/${encodedKey}/presigned-url`,
        },
      });
    } catch (error) {
      if (file?.path) {
        await fs.promises.unlink(file.path).catch(() => {});
      }
      next(error);
    }
  };

  /**
   * 2. Presigned URL Direct Upload
   */
  public getPresignedUploadUrl = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const { fileName, contentType: inputContentType, category: inputCategory } = req.body;

      if (!fileName) {
        res.status(400).json({ success: false, message: 'fileName is required' });
        return;
      }

      const { key, category, contentType } = generateStorageKey(
        fileName,
        inputContentType,
        inputCategory
      );

      const presignedData = await this.service.getUploadPresignedUrl(key, contentType, 3600);

      res.status(200).json({
        success: true,
        message: 'Presigned upload URL generated successfully',
        data: {
          uploadUrl: presignedData.uploadUrl,
          key: presignedData.key,
          bucket: presignedData.bucket,
          category,
          contentType,
          expiresInSeconds: presignedData.expiresInSeconds,
          method: 'PUT',
          note: 'Make a PUT request directly to uploadUrl with file binary as body and Content-Type header matching contentType.',
        },
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * 3. View / Stream Media
   */
  public viewOrStreamMedia = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const key = MediaController.getParamKey(req);
      const range = req.headers.range;

      const { stream, contentLength, contentType, contentRange, acceptRanges } =
        await this.service.getObjectStream(key, range);

      const resolvedContentType = contentType || 'application/octet-stream';

      const headers: Record<string, string | number> = {
        'Content-Type': resolvedContentType,
        'Accept-Ranges': acceptRanges || 'bytes',
        'Content-Disposition': 'inline',
      };

      if (contentLength !== undefined) {
        headers['Content-Length'] = contentLength;
      }

      if (range && contentRange) {
        headers['Content-Range'] = contentRange;
        res.writeHead(206, headers);
      } else {
        res.writeHead(200, headers);
      }

      // Prevent memory / socket leak on aborted client requests (e.g. video seeking, tab close)
      res.on('close', () => {
        stream.destroy();
      });

      stream.pipe(res);
    } catch (error: unknown) {
      const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
        res.status(404).json({ success: false, message: 'Object not found in storage' });
        return;
      }
      next(error);
    }
  };

  /**
   * 4. Force File Download
   */
  public downloadMedia = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const key = MediaController.getParamKey(req);
      const fileName = path.basename(key);

      const { stream, contentLength, contentType } = await this.service.getObjectStream(key);

      const headers: Record<string, string | number> = {
        'Content-Type': contentType || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${fileName}"`,
      };

      if (contentLength !== undefined) {
        headers['Content-Length'] = contentLength;
      }

      res.writeHead(200, headers);

      // Prevent socket leak if client aborts download
      res.on('close', () => {
        stream.destroy();
      });

      stream.pipe(res);
    } catch (error: unknown) {
      const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
        res.status(404).json({ success: false, message: 'Object not found' });
        return;
      }
      next(error);
    }
  };

  /**
   * 5. Get Presigned Download/Playback URL
   */
  public getPresignedDownloadUrl = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const key = MediaController.getParamKey(req);
      const downloadUrl = await this.service.getDownloadPresignedUrl(key);

      res.status(200).json({
        success: true,
        data: {
          key,
          downloadUrl,
          expiresInSeconds: 3600,
        },
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * 6. List Media (with Pagination, Prefix, Delimiter, and Search support)
   */
  public listMedia = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const category = req.query.category as MediaCategory | undefined;
      const prefix = req.query.prefix as string | undefined;
      const delimiter = req.query.delimiter as string | undefined;
      const continuationToken = (req.query.continuationToken || req.query.cursor) as
        string | undefined;
      const limitStr = (req.query.limit || req.query.maxKeys) as string | undefined;
      const limit = limitStr ? parseInt(limitStr, 10) : undefined;
      const search = req.query.search as string | undefined;
      const sortBy = req.query.sortBy as 'key' | 'size' | 'lastModified' | undefined;
      const sortOrder = req.query.sortOrder as 'asc' | 'desc' | undefined;

      const result = await this.service.listPaginated({
        category,
        prefix,
        delimiter,
        continuationToken,
        maxKeys: limit,
        search,
        sortBy,
        sortOrder,
      });

      const formatted = result.items.map((item) => {
        const itemCategory = detectCategory(undefined, item.key);
        const encodedKey = encodeURIComponent(item.key);

        return {
          ...item,
          category: itemCategory,
          viewUrl: `/api/media/${encodedKey}/view`,
          downloadUrl: `/api/media/${encodedKey}/download`,
          presignedUrlEndpoint: `/api/media/${encodedKey}/presigned-url`,
        };
      });

      res.status(200).json({
        success: true,
        count: formatted.length,
        filter: category || 'all',
        prefix: prefix || '',
        folders: result.folders,
        pagination: {
          limit: result.limit,
          hasMore: result.hasMore,
          continuationToken: result.continuationToken || null,
          nextContinuationToken: result.nextContinuationToken || null,
          totalCount: result.totalCount,
        },
        data: formatted,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * 6b. Get Virtual Folders
   * GET /api/media/folders?prefix=...
   */
  public getFolders = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const prefix = (req.query.prefix as string) || undefined;
      const folders = await this.service.getFolders(prefix);

      res.status(200).json({
        success: true,
        currentPrefix: prefix || '',
        count: folders.length,
        data: folders,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * 7. Delete Media
   */
  public deleteMedia = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const key = MediaController.getParamKey(req);
      await this.service.delete(key);

      res.status(200).json({
        success: true,
        message: `Object "${key}" deleted successfully`,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * 8. Storage Statistics & Metrics
   */
  public getStats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const prefix = req.query.prefix as string | undefined;
      const stats = await this.service.getStats(prefix);

      res.status(200).json({
        success: true,
        data: stats,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * 9. Batch Delete Media Objects
   */
  public deleteBatch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const keys = req.body?.keys;

      if (!Array.isArray(keys) || keys.length === 0) {
        res.status(400).json({
          success: false,
          message: 'An array of object "keys" is required in request body',
        });
        return;
      }

      const sanitizedKeys = keys.filter(
        (k): k is string => typeof k === 'string' && k.trim() !== ''
      );

      if (sanitizedKeys.length === 0) {
        res.status(400).json({
          success: false,
          message: 'At least one non-empty object key must be provided',
        });
        return;
      }

      const result = await this.service.deleteMany(sanitizedKeys);

      res.status(200).json({
        success: result.errors.length === 0,
        message: `Batch delete completed: ${result.successCount} deleted, ${result.errorCount} failed`,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * 10. Get Object Metadata & Properties
   */
  public getMetadata = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const key = MediaController.getParamKey(req);
      const metadata = await this.service.getMetadata(key);

      res.status(200).json({
        success: true,
        data: metadata,
      });
    } catch (error: unknown) {
      const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === 'NotFound' || err.$metadata?.httpStatusCode === 404) {
        res.status(404).json({ success: false, message: 'Object not found in storage' });
        return;
      }
      next(error);
    }
  };

  /**
   * 11. Check Object Existence (HEAD or GET)
   */
  public checkExists = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const key = MediaController.getParamKey(req);
      const exists = await this.service.exists(key);

      if (req.method === 'HEAD') {
        if (exists) {
          res.status(200).end();
        } else {
          res.status(404).end();
        }
        return;
      }

      res.status(200).json({
        success: true,
        data: { key, exists },
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * 12. Copy Media Object
   */
  public copyMedia = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { sourceKey, destinationKey } = req.body;

      if (
        !sourceKey ||
        typeof sourceKey !== 'string' ||
        !destinationKey ||
        typeof destinationKey !== 'string'
      ) {
        res.status(400).json({
          success: false,
          message: '"sourceKey" and "destinationKey" are both required strings',
        });
        return;
      }

      const result = await this.service.copy(sourceKey.trim(), destinationKey.trim());

      res.status(200).json({
        success: true,
        message: `Object copied successfully from "${sourceKey}" to "${destinationKey}"`,
        data: result,
      });
    } catch (error: unknown) {
      const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
        res.status(404).json({ success: false, message: 'Source object not found in storage' });
        return;
      }
      next(error);
    }
  };

  /**
   * 13. Move / Rename Media Object
   */
  public moveMedia = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { sourceKey, destinationKey } = req.body;

      if (
        !sourceKey ||
        typeof sourceKey !== 'string' ||
        !destinationKey ||
        typeof destinationKey !== 'string'
      ) {
        res.status(400).json({
          success: false,
          message: '"sourceKey" and "destinationKey" are both required strings',
        });
        return;
      }

      if (sourceKey.trim() === destinationKey.trim()) {
        res.status(400).json({
          success: false,
          message: '"destinationKey" must be different from "sourceKey"',
        });
        return;
      }

      const result = await this.service.move(sourceKey.trim(), destinationKey.trim());

      res.status(200).json({
        success: true,
        message: `Object moved/renamed successfully to "${destinationKey}"`,
        data: result,
      });
    } catch (error: unknown) {
      const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) {
        res.status(404).json({ success: false, message: 'Source object not found in storage' });
        return;
      }
      next(error);
    }
  };

  /**
   * 14. Direct Batch Server Upload (Multi-File)
   */
  public uploadMultiple = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const rawFiles = req.files;
    let files: Express.Multer.File[] = [];

    if (Array.isArray(rawFiles)) {
      files = rawFiles;
    } else if (rawFiles && typeof rawFiles === 'object') {
      files = Object.values(rawFiles).flat();
    } else if (req.file) {
      files = [req.file];
    }

    if (!files || files.length === 0) {
      res.status(400).json({ success: false, message: 'No files provided for upload' });
      return;
    }

    const preferredCategory = req.body.category as MediaCategory | undefined;

    try {
      const uploadPromises = files.map(async (file) => {
        const { key, category, contentType } = generateStorageKey(
          file.originalname,
          file.mimetype,
          preferredCategory
        );

        const fileStream = fs.createReadStream(file.path);

        const result = await this.service.upload({
          key,
          body: fileStream,
          contentType,
          contentLength: file.size,
          metadata: {
            originalName: file.originalname,
            category,
            uploadedAt: new Date().toISOString(),
          },
        });

        await fs.promises.unlink(file.path).catch(() => {});
        const encodedKey = encodeURIComponent(result.key);

        return {
          key: result.key,
          bucket: result.bucket,
          category,
          size: file.size,
          contentType,
          originalName: file.originalname,
          viewUrl: `/api/media/${encodedKey}/view`,
          downloadUrl: `/api/media/${encodedKey}/download`,
          presignedUrlEndpoint: `/api/media/${encodedKey}/presigned-url`,
        };
      });

      const uploaded = await Promise.all(uploadPromises);

      res.status(201).json({
        success: true,
        message: `${uploaded.length} file(s) uploaded successfully`,
        count: uploaded.length,
        data: uploaded,
      });
    } catch (error) {
      for (const file of files) {
        if (file?.path) {
          await fs.promises.unlink(file.path).catch(() => {});
        }
      }
      next(error);
    }
  };

  /**
   * 15. Presigned Batch Direct Upload URLs
   */
  public getPresignedUploadUrls = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const filesInput = req.body?.files;

      if (!Array.isArray(filesInput) || filesInput.length === 0) {
        res.status(400).json({
          success: false,
          message: 'An array of "files" with at least one item is required',
        });
        return;
      }

      const ticketsPromises = filesInput.map(
        async (item: { fileName: string; contentType?: string; category?: MediaCategory }) => {
          if (!item.fileName) {
            throw new Error('Every file object must include a "fileName"');
          }

          const { key, category, contentType } = generateStorageKey(
            item.fileName,
            item.contentType,
            item.category
          );

          const presignedData = await this.service.getUploadPresignedUrl(key, contentType, 3600);

          return {
            originalName: item.fileName,
            uploadUrl: presignedData.uploadUrl,
            key: presignedData.key,
            bucket: presignedData.bucket,
            category,
            contentType,
            expiresInSeconds: presignedData.expiresInSeconds,
            method: 'PUT',
          };
        }
      );

      const tickets = await Promise.all(ticketsPromises);

      res.status(200).json({
        success: true,
        message: `${tickets.length} presigned upload ticket(s) generated successfully`,
        count: tickets.length,
        data: tickets,
      });
    } catch (error) {
      next(error);
    }
  };

  // Static backward compatibility wrappers for existing server routes
  private static defaultController = new MediaController();
  public static uploadDirect = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.uploadDirect(req, res, next);
  public static getPresignedUploadUrl = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.getPresignedUploadUrl(req, res, next);
  public static viewOrStreamMedia = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.viewOrStreamMedia(req, res, next);
  public static downloadMedia = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.downloadMedia(req, res, next);
  public static getPresignedDownloadUrl = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.getPresignedDownloadUrl(req, res, next);
  public static listMedia = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.listMedia(req, res, next);
  public static getFolders = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.getFolders(req, res, next);
  public static deleteMedia = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.deleteMedia(req, res, next);
  public static getStats = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.getStats(req, res, next);
  public static deleteBatch = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.deleteBatch(req, res, next);
  public static getMetadata = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.getMetadata(req, res, next);
  public static checkExists = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.checkExists(req, res, next);
  public static copyMedia = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.copyMedia(req, res, next);
  public static moveMedia = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.moveMedia(req, res, next);
  public static uploadMultiple = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.uploadMultiple(req, res, next);
  public static getPresignedUploadUrls = (req: Request, res: Response, next: NextFunction) =>
    MediaController.defaultController.getPresignedUploadUrls(req, res, next);
}
