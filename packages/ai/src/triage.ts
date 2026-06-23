import Anthropic from "@anthropic-ai/sdk";
import {
  triageResult,
  triageToolName,
  type TriageResult,
  type RequestType,
  type Priority,
} from "@si/shared";

export interface TriageInput {
  title: string;
  body: string;
  type?: RequestType;
  projectNames?: string[];
}

const SYSTEM_PROMPT = `당신은 SI(시스템 통합) 회사의 요청 분류 보조원입니다.
클라이언트가 제출한 요청을 읽고 유형/우선순위/요약/태그를 "제안"합니다.
당신은 제안만 하며 최종 결정은 사람(PM)이 합니다. 한국어로 간결하게 작성하세요.
반드시 submit_triage 도구를 호출해 구조화된 결과만 반환하세요.`;

const TRIAGE_TOOL: Anthropic.Tool = {
  name: triageToolName,
  description: "요청 트리아지 결과를 제출합니다.",
  input_schema: {
    type: "object",
    properties: {
      suggestedType: {
        type: "string",
        enum: ["GENERAL", "CHANGE", "NEW_DEV_PROPOSAL"],
        description: "일반요청/변경요청/추가개발제안",
      },
      suggestedPriority: {
        type: "string",
        enum: ["LOW", "MEDIUM", "HIGH", "URGENT"],
      },
      summary: { type: "string", description: "한국어 한두 문장 요약" },
      suggestedTags: { type: "array", items: { type: "string" }, maxItems: 10 },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      reasoning: { type: "string" },
    },
    required: ["suggestedType", "suggestedPriority", "summary", "suggestedTags", "confidence"],
  },
};

function buildPrompt(input: TriageInput): string {
  const projects = input.projectNames?.length
    ? `\n알려진 프로젝트: ${input.projectNames.join(", ")}`
    : "";
  return `다음 요청을 분류해 주세요.${projects}

제목: ${input.title}
내용: ${input.body || "(내용 없음)"}
${input.type ? `요청자가 고른 유형: ${input.type}` : ""}`;
}

/**
 * 요청 트리아지. ANTHROPIC_API_KEY 가 있으면 Claude tool-use, 없으면 결정적 휴리스틱.
 * 반환값은 항상 @si/shared 의 triageResult 스키마를 통과한다.
 */
export async function triageRequest(input: TriageInput): Promise<TriageResult> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return triageResult.parse(heuristicTriage(input));

  try {
    const client = new Anthropic({ apiKey: key });
    const model = process.env.ANTHROPIC_TRIAGE_MODEL ?? "claude-sonnet-4-6";
    const msg = await client.messages.create({
      model,
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      tools: [TRIAGE_TOOL],
      tool_choice: { type: "tool", name: triageToolName },
      messages: [{ role: "user", content: buildPrompt(input) }],
    });
    const tool = msg.content.find((c) => c.type === "tool_use");
    if (!tool || tool.type !== "tool_use") return triageResult.parse(heuristicTriage(input));
    return triageResult.parse(tool.input);
  } catch {
    // API 실패 시에도 파이프라인이 멈추지 않도록 폴백
    return triageResult.parse(heuristicTriage(input));
  }
}

/** 키 없이도 동작하는 결정적 휴리스틱 트리아지 */
export function heuristicTriage(input: TriageInput): TriageResult {
  const text = `${input.title} ${input.body}`.toLowerCase();

  const suggestedType: RequestType =
    input.type ??
    (/(추가\s*개발|신규|새\s*기능|개발\s*제안|만들어)/.test(text)
      ? "NEW_DEV_PROPOSAL"
      : /(변경|수정|바꿔|교체|개선|고쳐)/.test(text)
        ? "CHANGE"
        : "GENERAL");

  const suggestedPriority: Priority = /(긴급|장애|안\s*됨|안돼|먹통|critical|급함|결제\s*안)/.test(text)
    ? "URGENT"
    : /(빨리|중요|우선|asap)/.test(text)
      ? "HIGH"
      : "MEDIUM";

  const stop = new Set(["그리고", "해주세요", "합니다", "요청", "관련", "부분", "내용"]);
  const tags = Array.from(
    new Set(
      text
        .split(/[^a-z0-9가-힣]+/)
        .filter((w) => w.length >= 2 && !stop.has(w)),
    ),
  ).slice(0, 5);

  const summary =
    (input.body || input.title).slice(0, 120) +
    ((input.body || input.title).length > 120 ? "…" : "");

  return {
    suggestedType,
    suggestedPriority,
    summary,
    suggestedTags: tags,
    confidence: 0.4,
    reasoning: "휴리스틱 분류 (ANTHROPIC_API_KEY 미설정)",
  };
}
