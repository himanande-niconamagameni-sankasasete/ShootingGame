import admin from 'firebase-admin';

const ALLOWED_GAME_COLLECTIONS = {
  shooting: 'scores_shooting',
  shisensho: 'scores_shisensho',
};

function getDb() {
  if (!admin.apps.length) {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

    if (!projectId || !clientEmail || !privateKey) {
      throw new Error('Missing Firebase Admin environment variables');
    }

    admin.initializeApp({
      credential: admin.credential.cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
  }
  return admin.firestore();
}

function resolveCollection(rawGameId) {
  const gameId = typeof rawGameId === 'string' ? rawGameId.trim() : '';
  const collectionName = ALLOWED_GAME_COLLECTIONS[gameId];
  return collectionName ? { gameId, collectionName } : null;
}

function normalizeMode(rawMode) {
  if (typeof rawMode !== 'string') return '';
  return rawMode.trim().toUpperCase().slice(0, 32);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  try {
    const db = getDb();

    if (req.method === 'GET') {
      const resolved = resolveCollection(req.query?.gameId);
      if (!resolved) {
        return res.status(400).json({ error: 'Invalid or unsupported gameId' });
      }

      const mode = normalizeMode(req.query?.mode);
      const limitParam = Number(req.query?.limit ?? 10);
      const limit = Number.isFinite(limitParam)
        ? Math.min(Math.max(Math.trunc(limitParam), 1), 50)
        : 10;

      let query = db.collection(resolved.collectionName);
      if (mode) {
        query = query.where('mode', '==', mode);
      }

      const snapshot = await query
        .orderBy('score', 'desc')
        .limit(limit)
        .get();

      const scores = snapshot.docs.map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          name: data.name ?? 'Anonymous',
          mode: data.mode ?? null,
          score: Number(data.score ?? 0),
          createdAt: data.createdAt?.toDate?.()?.toISOString() ?? null,
        };
      });

      return res.status(200).json({
        gameId: resolved.gameId,
        mode: mode || null,
        scores,
      });
    }

    if (req.method === 'POST') {
      const body =
        typeof req.body === 'string'
          ? JSON.parse(req.body || '{}')
          : req.body || {};

      const resolved = resolveCollection(body.gameId);
      if (!resolved) {
        return res.status(400).json({ error: 'Invalid or unsupported gameId' });
      }

      const score = Number(body.score);
      if (!Number.isFinite(score) || score < 0 || score > 999999999) {
        return res.status(400).json({ error: 'Invalid score' });
      }

      const rawName = typeof body.name === 'string' ? body.name.trim() : '';
      const name = rawName ? rawName.slice(0, 20) : 'Anonymous';
      const mode = normalizeMode(body.mode) || 'DEFAULT';

      const docRef = await db.collection(resolved.collectionName).add({
        gameId: resolved.gameId,
        mode,
        name,
        score: Math.trunc(score),
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      return res.status(201).json({
        ok: true,
        id: docRef.id,
        gameId: resolved.gameId,
        mode,
      });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    console.error('api/scores error:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
