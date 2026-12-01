// The parts that compare the time of a CI job with recent runs on main (scripts/job-time-parts.ts): the median,
// the notice at 1.5 times, and the output when no comparison is possible
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  RETRY_WAIT_MS,
  durationOf,
  failedLines,
  getWithRetry,
  judge,
  median,
  okResult,
} from "../../scripts/job-time-parts.ts";

const job = (started: string | null, completed: string | null) => ({
  name: "oracle (0/4)",
  status: "completed",
  conclusion: "success",
  started_at: started,
  completed_at: completed,
  runner_name: "r",
});

test("ジョブの時間: 終わったジョブの秒数。時刻がなければ undefined", () => {
  assert.equal(durationOf(job("2026-11-08T10:00:00Z", "2026-11-08T10:03:30Z")), 210);
  assert.equal(durationOf(job(null, "2026-11-08T10:03:30Z")), undefined);
  assert.equal(durationOf(job("2026-11-08T10:00:00Z", null)), undefined);
});

test("ジョブの時間: 中央値（奇数・偶数・空）", () => {
  assert.equal(median([300, 100, 200]), 200);
  assert.equal(median([100, 200, 300, 400]), 250);
  assert.equal(median([]), undefined);
});

test("ジョブの時間: 直近 3 回の中央値の 1.5 倍を超えたら注意を出し、以内なら出さない", () => {
  const over = judge("oracle (0/4)", 301, [200, 100, 300]);
  assert.equal(over.notice, true);
  assert.ok(over.lines.some((l) => l.startsWith("**注意**")));
  const within = judge("oracle (0/4)", 300, [200, 100, 300]);
  assert.equal(within.notice, false);
  assert.ok(within.lines.some((l) => l.includes("中央値 200 秒、1.50 倍")));
  // Values from the fourth on are not used
  assert.equal(judge("x", 301, [200, 200, 200, 10]).notice, true);
});

test("ジョブの時間: 比べる値が 3 回に満たなければ、比べられなかったことを出す（注意は出さない）", () => {
  const r = judge("oracle (0/4)", 999, [100, 100]);
  assert.equal(r.notice, false);
  assert.ok(r.lines.some((l) => l.startsWith("比べられなかった: ") && l.includes("2 回しかない")));
});

test("ジョブの時間: GitHub の API の 5xx と通信の失敗は待って 1 回だけ再試行し、2 回目の結果を使う。4xx（429 を含む）は再試行しない", async () => {
  // "network" instead of a status makes that fetch a network failure (status 0); "throw" makes the fetch throw
  const run = async (statuses: (number | "network" | "throw")[]) => {
    const calls: number[] = [];
    const waits: number[] = [];
    let i = 0;
    const result = await getWithRetry(
      "/x",
      async () => {
        const status = statuses[i++]!;
        calls.push(typeof status === "number" ? status : status === "network" ? 0 : -1);
        if (status === "throw") throw new Error("GITHUB_TOKEN is not set");
        if (status === "network") return { status: 0, error: "fetch failed" };
        return status === 200 ? { status, body: { ok: true } } : { status };
      },
      async (ms) => {
        waits.push(ms);
      },
    ).then(
      (body) => ({ body }),
      (e: unknown) => ({ error: (e as Error).message }),
    );
    return { result, calls, waits };
  };
  // A success takes one call and no wait
  assert.deepEqual(await run([200]), { result: { body: { ok: true } }, calls: [200], waits: [] });
  // A success after a 5xx returns that body (one wait)
  assert.deepEqual(await run([502, 200]), {
    result: { body: { ok: true } },
    calls: [502, 200],
    waits: [RETRY_WAIT_MS],
  });
  // Two 5xx fail with the second status (there is no third call)
  assert.deepEqual(await run([502, 503, 200]), {
    result: { error: "GET /x: HTTP 503" },
    calls: [502, 503],
    waits: [RETRY_WAIT_MS],
  });
  // A 4xx is not retried (429 neither: waiting 10 seconds does not fix it)
  assert.deepEqual(await run([404, 200]), {
    result: { error: "GET /x: HTTP 404" },
    calls: [404],
    waits: [],
  });
  assert.deepEqual(await run([429, 200]), {
    result: { error: "GET /x: HTTP 429" },
    calls: [429],
    waits: [],
  });
  // A success after a network failure returns that body
  assert.deepEqual(await run(["network", 200]), {
    result: { body: { ok: true } },
    calls: [0, 200],
    waits: [RETRY_WAIT_MS],
  });
  // Two network failures fail with the second reason
  assert.deepEqual(await run(["network", "network"]), {
    result: { error: "GET /x: fetch failed" },
    calls: [0, 0],
    waits: [RETRY_WAIT_MS],
  });
  // An error thrown by the fetch (a configuration mistake, ...) is not a temporary failure and is not retried
  assert.deepEqual(await run(["throw", 200]), {
    result: { error: "GITHUB_TOKEN is not set" },
    calls: [-1],
    waits: [],
  });
});

test("取得に失敗した行の見出しは、分かっていればジョブの名前、なければ GITHUB_JOB を付ける", () => {
  assert.deepEqual(
    failedLines("取得に失敗した（x）", "promise-coverage-part (2)", "promise-coverage-part"),
    [
      "### ジョブの時間: promise-coverage-part (2)",
      "",
      "比べられなかった: 取得に失敗した（x）",
      "",
    ],
  );
  assert.equal(
    failedLines("r", undefined, "promise-coverage-part")[0],
    "### ジョブの時間: promise-coverage-part（行列の値は分からない）",
  );
  assert.equal(failedLines("r", undefined, undefined)[0], "### ジョブの時間");
  assert.equal(failedLines("r", undefined, "")[0], "### ジョブの時間");
});

test("ジョブの時間: 本文の読み込みの途中で切れた応答は通信の失敗として 1 回だけ再試行し、JSON でない本文は再試行しない", async () => {
  // A body cut in the middle (Node.js's fetch throws "terminated") is status 0 with the reason
  assert.deepEqual(
    await okResult(200, async () => {
      throw new TypeError("terminated");
    }),
    { status: 0, error: "reading the body: terminated" },
  );
  // A whole body is parsed as JSON
  assert.deepEqual(await okResult(200, async () => '{"jobs":[]}'), {
    status: 200,
    body: { jobs: [] },
  });
  // A body that is not JSON throws (not a temporary failure)
  await assert.rejects(
    okResult(200, async () => "<html>"),
    (e: unknown) => e instanceof SyntaxError,
  );
  // Through getWithRetry: a cut body, then a whole body, gives the second body after one wait
  const bodies = [null, '{"ok":true}'];
  const waits: number[] = [];
  let i = 0;
  const body = await getWithRetry(
    "/x",
    () =>
      okResult(200, async () => {
        const b = bodies[i++];
        if (b === null || b === undefined) throw new TypeError("terminated");
        return b;
      }),
    async (ms) => {
      waits.push(ms);
    },
  );
  assert.deepEqual(
    { body, waits, calls: i },
    { body: { ok: true }, waits: [RETRY_WAIT_MS], calls: 2 },
  );
  // Two cut bodies throw with the reason (the caller turns it into the "could not compare" lines)
  i = 0;
  bodies[1] = null;
  await assert.rejects(
    getWithRetry(
      "/x",
      () =>
        okResult(200, async () => {
          const b = bodies[i++];
          if (b === null || b === undefined) throw new TypeError("terminated");
          return b;
        }),
      async () => {},
    ),
    { message: "GET /x: reading the body: terminated" },
  );
});
