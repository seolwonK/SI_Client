/**
 * SSRF 방어 유틸 — 순수 함수(node/DOM 빌트인 미사용)라 클라이언트 번들에도 안전.
 * 자사 사이트 임포트 전제: 캡처 워커가 사용자 URL 을 실브라우저로 로드하므로
 * 내부망/메타데이터/루프백 주소·비표준 스킴을 차단하고, 등록 도메인으로만 제한한다.
 *
 * URL 파싱(`new URL`)은 전역 URL 이 있는 호출측(Node 워커 / Next 서버)에서 수행하고,
 * 여기서는 파싱된 구성요소(스킴/호스트 등)에 대한 판별만 담당한다.
 */

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfError";
  }
}

/** 점표기 IPv4 가 사설/루프백/링크로컬/CGNAT 대역인가 */
export function isPrivateIpv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const octets = [m[1], m[2], m[3], m[4]].map((s) => Number(s));
  if (octets.some((n) => n > 255)) return false;
  const [a, b] = octets as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8 (현재 호스트)
  if (a === 10) return true; // 10/8 사설
  if (a === 127) return true; // 루프백
  if (a === 169 && b === 254) return true; // 링크로컬 169.254/16 (클라우드 메타데이터 169.254.169.254 포함)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12 사설
  if (a === 192 && b === 168) return true; // 192.168/16 사설
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64/10 CGNAT
  return false;
}

/** IPv6 가 루프백/미지정/ULA/링크로컬/IPv4매핑-사설인가 */
export function isPrivateIpv6(ip: string): boolean {
  let h = ip.toLowerCase();
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  const zone = h.indexOf("%");
  if (zone >= 0) h = h.slice(0, zone); // 존 식별자(fe80::1%eth0) 제거
  if (h === "::1" || h === "::") return true; // 루프백 / 미지정
  if (h.startsWith("fc") || h.startsWith("fd")) return true; // ULA fc00::/7
  if (/^fe[89ab]/.test(h)) return true; // 링크로컬 fe80::/10
  const mapped = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(h);
  if (mapped) return isPrivateIpv4(mapped[1]!); // IPv4 매핑 ::ffff:a.b.c.d
  return false;
}

export function isPrivateIp(ip: string): boolean {
  return isPrivateIpv4(ip) || isPrivateIpv6(ip);
}

/** `new URL` 인스턴스가 그대로 들어맞는 최소 구성요소 */
export interface UrlParts {
  protocol: string;
  username: string;
  password: string;
  hostname: string;
}

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

/**
 * 파싱된 URL 구성요소의 SSRF 차단 사유를 반환(허용이면 null).
 * 리터럴 IP 수준 검사만 수행 — DNS 해석 후 사설 IP 차단은 워커에서 별도로 한다.
 */
export function urlBlockReason(parts: UrlParts): string | null {
  if (!ALLOWED_PROTOCOLS.has(parts.protocol)) return "http/https 주소만 가져올 수 있습니다.";
  if (parts.username || parts.password) return "자격증명이 포함된 URL 은 허용되지 않습니다.";

  let host = parts.hostname.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1); // IPv6 브래킷 제거
  host = host.replace(/\.$/, ""); // FQDN 후행 점 제거 (localhost. / foo.internal. 우회 방지)
  if (!host) return "호스트가 비어 있습니다.";
  if (host === "localhost" || host.endsWith(".localhost")) return "로컬 주소(localhost)는 허용되지 않습니다.";
  if (host.endsWith(".local") || host.endsWith(".internal")) return "내부 도메인은 허용되지 않습니다.";

  // 점/숫자로만 이뤄진(IPv4 의도) 호스트는 표준 점표기만 허용해 8진/정수형 우회를 차단
  if (/^[0-9.]+$/.test(host)) {
    const canonical =
      /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.test(host) &&
      host.split(".").every((s) => s === String(Number(s)) && Number(s) <= 255);
    if (!canonical) return "비표준 IP 형식은 허용되지 않습니다.";
  }
  if (/^(0x|0b)/i.test(host)) return "비표준 IP 형식은 허용되지 않습니다.";

  if (isPrivateIp(host)) return "내부/사설 IP 주소는 허용되지 않습니다.";
  return null;
}

/** 호스트가 허용 도메인과 정확히 일치하거나 그 서브도메인인가(접미사 스푸핑 방지) */
export function hostMatchesDomain(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  const d = domain
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^\*\.?/, ""); // 와일드카드 접두(*. ) 제거
  if (!d) return false;
  return h === d || h.endsWith("." + d);
}

export function hostMatchesAnyDomain(host: string, domains: string[]): boolean {
  return domains.some((d) => hostMatchesDomain(host, d));
}
