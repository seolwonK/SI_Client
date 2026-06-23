// SSRF 가드 단위테스트 (@si/shared/ssrf). 캡처 파이프라인의 보안 경계라 design-import 하니스에서 검증.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isPrivateIp, urlBlockReason, hostMatchesDomain, hostMatchesAnyDomain } from "@si/shared";

const reason = (raw: string) => urlBlockReason(new URL(raw));

test("isPrivateIp: 사설/루프백/링크로컬/ULA 판별", () => {
  for (const ip of [
    "127.0.0.1", "10.0.0.5", "172.16.0.1", "172.31.255.1", "192.168.1.1",
    "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "::ffff:127.0.0.1",
  ]) {
    assert.equal(isPrivateIp(ip), true, `사설이어야 함: ${ip}`);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "2606:4700::1111"]) {
    assert.equal(isPrivateIp(ip), false, `공개여야 함: ${ip}`);
  }
});

test("urlBlockReason: 내부망/메타데이터/우회 IP 차단", () => {
  for (const raw of [
    "http://localhost/", "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/",
    "http://10.1.2.3/", "http://192.168.0.1/", "http://[::1]/",
    "http://2130706433/", "http://0x7f000001/", "http://0177.0.0.1/",
    "http://foo.local/", "http://bar.internal/",
    "http://localhost./", "http://bar.internal./", // FQDN 후행 점 우회
  ]) {
    assert.ok(reason(raw), `차단되어야 함: ${raw}`);
  }
});

test("urlBlockReason: 자격증명·비http 스킴 차단", () => {
  assert.ok(reason("http://user:pass@example.com/"));
  assert.ok(reason("file:///etc/passwd"));
  assert.ok(reason("ftp://example.com/x"));
});

test("urlBlockReason: 정상 공개 URL 통과", () => {
  assert.equal(reason("https://goodshop.example.com/"), null);
  assert.equal(reason("https://example.com/page?q=1"), null);
  assert.equal(reason("http://shop.acme.co.kr/cart"), null);
});

test("hostMatchesDomain: 정확/서브도메인 일치 + 접미사 스푸핑 방지", () => {
  assert.equal(hostMatchesDomain("goodshop.example.com", "goodshop.example.com"), true);
  assert.equal(hostMatchesDomain("www.goodshop.example.com", "goodshop.example.com"), true);
  assert.equal(hostMatchesDomain("evilgoodshop.example.com", "goodshop.example.com"), false);
  assert.equal(hostMatchesDomain("goodshop.example.com.evil.com", "goodshop.example.com"), false);
  assert.equal(hostMatchesAnyDomain("a.site-b.com", ["site-a.com", "site-b.com"]), true);
  assert.equal(hostMatchesAnyDomain("other.com", ["site-a.com", "site-b.com"]), false);
});
