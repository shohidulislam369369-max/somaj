import express from 'express';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { and, eq, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { posts, worldMembers } from './src/db/schema.ts';
import { canViewerAccessPost, ViewerContext } from './src/lib/post-filters.ts';
import { authenticateBearerToken } from './src/middleware/auth.ts';
import { apiRateLimiter, securityHeadersMiddleware } from './src/middleware/security.ts';
import { apiRouter } from './src/server/routes.ts';
import { attachWebSocketServer } from './src/server/realtime.ts';

dotenv.config();

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '6mb' }));
  app.use('/api/v1', apiRateLimiter);

  app.get('/uploads/messenger/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!safeName || safeName.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
      return res.status(400).json({ success: false, error: 'Invalid file reference.' });
    }
    const filePath = path.resolve(process.cwd(), 'uploads', 'messenger', safeName);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ success: false, error: 'Attachment not found.' });
      }
    });
  });

  app.get('/uploads/reels/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!safeName || safeName.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
      return res.status(400).json({ success: false, error: 'Invalid reel media reference.' });
    }
    const filePath = path.resolve(process.cwd(), 'uploads', 'reels', safeName);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ success: false, error: 'Reel media not found.' });
      }
    });
  });

  app.get('/uploads/stories/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!safeName || safeName.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
      return res.status(400).json({ success: false, error: 'Invalid story media reference.' });
    }
    const filePath = path.resolve(process.cwd(), 'uploads', 'stories', safeName);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.sendFile(filePath, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ success: false, error: 'Story media not found.' });
      }
    });
  });

  app.get('/uploads/problems/:filename', async (req, res) => {
    const safeName = path.basename(req.params.filename || '');
    if (!safeName || safeName.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
      return res.status(400).json({ success: false, error: 'Invalid problem attachment reference.' });
    }

    try {
      const targetUrl = `/uploads/problems/${safeName}`;
      const matchedPosts = await db
        .select()
        .from(posts)
        .where(
          and(
            eq(posts.postType, 'problem'),
            sql`(${posts.problemAttachments}::text LIKE ${'%' + targetUrl + '%'} OR ${posts.mediaUrls}::text LIKE ${'%' + targetUrl + '%'})`,
          ),
        )
        .limit(5);

      const post = matchedPosts[0];
      const requiresAuthCheck =
        post &&
        (post.problemIsDraft ||
          post.visibility !== 'PUBLIC' ||
          (post.moderationStatus && post.moderationStatus !== 'PUBLISHED'));

      if (requiresAuthCheck && post) {
        const authHeader = req.headers.authorization;
        const headerToken =
          authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
        const token = headerToken || queryToken;

        const authResult = token ? await authenticateBearerToken(token) : null;
        const viewerUserId = authResult?.dbUser.id ?? null;
        const joinedWorldIds = new Set<number>();
        if (viewerUserId) {
          const memberships = await db
            .select({ worldId: worldMembers.worldId })
            .from(worldMembers)
            .where(eq(worldMembers.userId, viewerUserId));
          for (const m of memberships) joinedWorldIds.add(m.worldId);
        }
        const viewer: ViewerContext = {
          userId: viewerUserId,
          joinedWorldIds,
          isPlatformModerator:
            authResult?.dbUser.platformRole === 'MODERATOR' ||
            authResult?.dbUser.platformRole === 'ADMIN',
          hasActiveSession: Boolean(viewerUserId),
        };
        if (!canViewerAccessPost(post, viewer)) {
          return res.status(403).json({ success: false, error: 'You do not have access to this attachment.' });
        }
        res.setHeader('Cache-Control', 'private, max-age=3600');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=604800');
      }

      const filePath = path.resolve(process.cwd(), 'uploads', 'problems', safeName);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.sendFile(filePath, (err) => {
        if (err && !res.headersSent) {
          res.status(404).json({ success: false, error: 'Problem attachment not found.' });
        }
      });
    } catch (err) {
      console.error('Serve problem attachment error:', err);
      if (!res.headersSent) {
        return res.status(500).json({ success: false, error: 'Failed to serve attachment.' });
      }
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'somaj-ecosystem' });
  });

  app.use('/api/v1', apiRouter);

  attachWebSocketServer(server);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SOMAJ Social Operating Ecosystem listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SOMAJ server:', err);
  process.exit(1);
});
