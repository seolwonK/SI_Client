"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Wand2, Loader2, MousePointerClick } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { PageSnapshot, SnapshotNode, DesignDoc, DesignNode } from "@si/shared";

interface Entry {
  path: number[];
  node: SnapshotNode;
}

function flatten(node: SnapshotNode, path: number[] = [], acc: Entry[] = []): Entry[] {
  acc.push({ path, node });
  node.children?.forEach((c, i) => flatten(c, [...path, i], acc));
  return acc;
}

const firstFill = (n: DesignNode, type: "SOLID" | "IMAGE") =>
  n.fills?.find((f) => f.type === type);

/** DesignDoc 노드를 읽기전용 시각 렌더 (절대좌표 — 캡처 레이아웃 재현) */
function DesignNodeView({ node }: { node: DesignNode }) {
  const solid = firstFill(node, "SOLID");
  const radius = node.radius;
  const style: React.CSSProperties = {
    position: "absolute",
    left: node.x,
    top: node.y,
    width: node.w,
    height: node.h,
    background: solid?.color,
    borderRadius: radius ? `${radius.tl}px ${radius.tr}px ${radius.br}px ${radius.bl}px` : undefined,
    border: node.strokes?.[0] ? `${node.strokes[0].width}px solid ${node.strokes[0].color}` : undefined,
    boxShadow: node.shadows?.[0]
      ? `${node.shadows[0].x}px ${node.shadows[0].y}px ${node.shadows[0].blur}px ${node.shadows[0].color}`
      : undefined,
    overflow: "hidden",
    boxSizing: "border-box",
  };

  if (node.type === "text") {
    return (
      <div
        style={{
          ...style,
          color: node.typography?.color,
          fontSize: node.typography?.fontSize,
          fontWeight: node.typography?.fontWeight as React.CSSProperties["fontWeight"],
          fontFamily: node.typography?.fontFamily,
          lineHeight: node.typography?.lineHeight,
          textAlign: node.typography?.textAlign as React.CSSProperties["textAlign"],
          display: "flex",
          alignItems: "center",
          whiteSpace: "nowrap",
        }}
      >
        {node.text}
      </div>
    );
  }

  const img = firstFill(node, "IMAGE") ?? (node.imageUrl ? { imageUrl: node.imageUrl } : undefined);
  return (
    <div style={style}>
      {img?.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img.imageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      )}
      {node.children?.map((c, i) => (
        <DesignNodeView key={i} node={c} />
      ))}
    </div>
  );
}

function ImportInner() {
  const searchParams = useSearchParams();
  const preloadId = searchParams.get("snapshot");
  const [url, setUrl] = useState("");
  const [snapshotId, setSnapshotId] = useState<string | null>(preloadId);
  const [selectedPath, setSelectedPath] = useState<number[] | null>(null);
  const [doc, setDoc] = useState<DesignDoc | null>(null);

  useEffect(() => {
    if (preloadId) setSnapshotId(preloadId);
  }, [preloadId]);

  const createSnapshot = trpc.design.createSnapshot.useMutation({
    onSuccess: ({ id }) => {
      setSnapshotId(id);
      setDoc(null);
      setSelectedPath(null);
      toast.success("캡처를 시작했습니다.");
    },
    onError: (e) => toast.error(e.message),
  });

  const snapshot = trpc.design.getSnapshot.useQuery(
    { id: snapshotId! },
    {
      enabled: !!snapshotId,
      refetchInterval: (q) =>
        q.state.data && q.state.data.status !== "PENDING" ? false : 1200,
    },
  );

  const convert = trpc.design.convert.useMutation({
    onSuccess: ({ doc }) => {
      setDoc(doc);
      toast.success("편집 가능한 디자인으로 가져왔습니다.");
    },
    onError: (e) => toast.error(e.message),
  });

  const tree = snapshot.data?.tree as PageSnapshot | null | undefined;
  const entries = useMemo(() => (tree ? flatten(tree.root).filter((e) => e.path.length > 0 && e.node.rect.w >= 8 && e.node.rect.h >= 8) : []), [tree]);

  const DISPLAY_W = 760;
  const scale = tree ? DISPLAY_W / tree.viewport.w : 1;
  const pathKey = (p: number[]) => p.join(".");

  const pickNode = (path: number[]) => {
    setSelectedPath(path);
    if (snapshotId) convert.mutate({ snapshotId, nodePath: path, name: url || "임포트" });
  };

  const status = snapshot.data?.status;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <Wand2 className="size-5 text-brand" />디자인 임포트
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          사이트 주소를 넣고, 화면에서 원하는 요소를 클릭하면 편집 가능한 디자인으로 가져옵니다.
        </p>
      </header>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          // 제어 상태 대신 폼에서 직접 읽어 붙여넣기/자동입력에도 견고
          const u = String(new FormData(e.currentTarget).get("url") ?? "").trim();
          if (u) {
            setUrl(u);
            createSnapshot.mutate({ pageUrl: u });
          } else {
            toast.error("사이트 주소를 입력하세요.");
          }
        }}
      >
        <Input
          name="url"
          defaultValue={url}
          placeholder="https://우리사이트.com/page"
          className="max-w-xl"
        />
        <Button type="submit" disabled={createSnapshot.isPending}>
          {createSnapshot.isPending && <Loader2 className="size-4 animate-spin" />}
          가져오기
        </Button>
      </form>

      {snapshotId && status === "PENDING" && (
        <Card>
          <CardContent className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />페이지를 렌더링해 캡처하는 중...
          </CardContent>
        </Card>
      )}
      {status === "FAILED" && (
        <Card>
          <CardContent className="p-6 text-sm text-destructive">
            캡처 실패: {snapshot.data?.error ?? "알 수 없는 오류"}
          </CardContent>
        </Card>
      )}

      {tree && snapshot.data?.screenshot_s3_key && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* 피커: 스크린샷 + 클릭 가능한 요소 박스 */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <MousePointerClick className="size-4 text-brand" />요소를 클릭하세요
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="relative w-fit overflow-hidden rounded-lg border" style={{ width: DISPLAY_W }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={snapshot.data.screenshot_s3_key} alt="캡처" style={{ width: DISPLAY_W, display: "block" }} />
                {entries.map((e) => {
                  const sel = selectedPath && pathKey(selectedPath) === pathKey(e.path);
                  return (
                    <button
                      key={pathKey(e.path)}
                      onClick={() => pickNode(e.path)}
                      title={`${e.node.tag}${e.node.role === "text" ? ` · ${e.node.text}` : ""}`}
                      className={cn(
                        "absolute cursor-pointer transition-colors",
                        sel ? "bg-brand/20 ring-2 ring-brand" : "hover:bg-brand/10 ring-1 ring-transparent hover:ring-brand/40",
                      )}
                      style={{
                        left: e.node.rect.x * scale,
                        top: e.node.rect.y * scale,
                        width: e.node.rect.w * scale,
                        height: e.node.rect.h * scale,
                      }}
                    />
                  );
                })}
              </div>
            </CardContent>
          </Card>

          {/* 미리보기: 편집 가능 DesignDoc 렌더 */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">가져온 디자인 (편집 가능 객체)</CardTitle>
            </CardHeader>
            <CardContent>
              {convert.isPending ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />변환 중...
                </p>
              ) : doc ? (
                <div className="overflow-auto rounded-lg border bg-[repeating-conic-gradient(#f3f3f0_0%_25%,#fafafa_0%_50%)] bg-[length:16px_16px] p-4">
                  <div
                    style={{
                      position: "relative",
                      width: doc.root.w,
                      height: doc.root.h,
                      transform: `scale(${Math.min(1, 320 / Math.max(1, doc.root.w))})`,
                      transformOrigin: "top left",
                    }}
                  >
                    <DesignNodeView node={doc.root} />
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">왼쪽에서 요소를 클릭하면 여기에 편집 가능한 디자인으로 나타납니다.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function ImportPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">불러오는 중...</p>}>
      <ImportInner />
    </Suspense>
  );
}
