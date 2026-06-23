export const EMBED_DIM = 1024;

/**
 * 텍스트 임베딩.
 * VOYAGE_API_KEY 가 있으면 voyage-3, 없으면 결정적 해시 임베딩(1024차원).
 * 해시 임베딩은 동일 텍스트 → 동일 벡터를 보장하므로 중복탐지 플럼빙 검증에 적합.
 */
export async function embed(text: string): Promise<number[]> {
  const key = process.env.VOYAGE_API_KEY;
  if (!key) return hashEmbed(text, EMBED_DIM);
  try {
    const res = await fetch("https://api.voyageai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        input: text,
        model: process.env.VOYAGE_MODEL ?? "voyage-3",
      }),
    });
    if (!res.ok) return hashEmbed(text, EMBED_DIM);
    const json = (await res.json()) as { data?: { embedding: number[] }[] };
    const vec = json.data?.[0]?.embedding;
    return vec && vec.length === EMBED_DIM ? vec : hashEmbed(text, EMBED_DIM);
  } catch {
    return hashEmbed(text, EMBED_DIM);
  }
}

/** 결정적 해시 임베딩 (FNV-1a 기반 bag-of-words, L2 정규화) */
export function hashEmbed(text: string, dim = EMBED_DIM): number[] {
  const v = new Array<number>(dim).fill(0);
  const tokens = text.toLowerCase().split(/[^a-z0-9가-힣]+/).filter(Boolean);
  for (const tok of tokens) {
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) {
      h ^= tok.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % dim;
    v[idx]! += 1;
  }
  let normSq = 0;
  for (const x of v) normSq += x * x;
  const norm = Math.sqrt(normSq) || 1;
  return v.map((x) => x / norm);
}

/** pgvector 리터럴 문자열 ('[0.1,0.2,...]') */
export function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(",")}]`;
}
