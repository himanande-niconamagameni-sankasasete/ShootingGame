import admin from 'firebase-admin';

const ALLOWED_GAME_COLLECTIONS = {
  shooting: 'scores_shooting',
  shisensho: 'scores_shisensho',
};

const KEEP_TOP_N = 5;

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

function normalizePlayerName(rawName) {
  if (typeof rawName !== 'string') return 'Anonymous';
  // 制御文字・改行を除去し、前後空白を削って最大20文字に制限
  const cleaned = rawName.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return cleaned ? cleaned.slice(0, 20) : 'Anonymous';
}

async function trimModeScores(db, collectionName, mode, keepTopN = KEEP_TOP_N) {
  const snapshot = await db
    .collection(collectionName)
    .where('mode', '==', mode)
    .orderBy('score', 'desc')
    .limit(keepTopN + 50)
    .get();

  if (snapshot.size <= keepTopN) return;

  const docsToDelete = snapshot.docs.slice(keepTopN);
  const batch = db.batch();
  for (const doc of docsToDelete) {
    batch.delete(doc.ref);
  }
  await batch.commit();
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
      const limitParam = Number(req.query?.limit ?? KEEP_TOP_N);
      const limit = Number.isFinite(limitParam)
        ? Math.min(Math.max(Math.trunc(limitParam), 1), 50)
        : KEEP_TOP_N;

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
          name: normalizePlayerName(data.name),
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

      const rawScore = Number(body.score);
      if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 999999999) {
        return res.status(400).json({ error: 'Invalid score' });
      }

      const score = Math.trunc(rawScore);
      const name = normalizePlayerName(body.name);
      const mode = normalizeMode(body.mode) || 'DEFAULT';

      // 現在のモード別上位5件を確認し、5位以下・同点なら書き込みをスキップ
      const topSnapshot = await db
        .collection(resolved.collectionName)
        .where('mode', '==', mode)
        .orderBy('score', 'desc')
        .limit(KEEP_TOP_N)
        .get();

      if (topSnapshot.size >= KEEP_TOP_N) {
        const fifthScore = Number(topSnapshot.docs[KEEP_TOP_N - 1].data().score ?? 0);
        if (score <= fifthScore) {
          return res.status(200).json({
            ok: true,
            saved: false,
            reason: 'not_in_top_5',
            gameId: resolved.gameId,
            mode,
            name,
          });
        }
      }

      const docRef = await db.collection(resolved.collectionName).add({
        gameId: resolved.gameId,
        mode,
        name,
        score,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      // 6位以降が残っていれば削除して上位5件に揃える
      await trimModeScores(db, resolved.collectionName, mode, KEEP_TOP_N);

      return res.status(201).json({
        ok: true,
        saved: true,
        id: docRef.id,
        gameId: resolved.gameId,
        mode,
        name,
      });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (err) {
    console.error('api/scores error:', err);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
