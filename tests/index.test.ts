import { describe, test, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import PromptVersionControl from "../src/index";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pvc-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("PromptVersionControl", () => {
  test("createPrompt stores version 1 and persists to disk", () => {
    const pvc = new PromptVersionControl({ storagePath: dir });
    const prompt = pvc.createPrompt("summarizer", "Summarize this text", "init");

    expect(prompt.name).toBe("summarizer");
    expect(prompt.currentVersion).toBe(1);
    expect(pvc.getLatestVersion(prompt.id)!.content).toBe("Summarize this text");
    expect(existsSync(join(dir, "prompts.json"))).toBe(true);
    expect(existsSync(join(dir, "versions.json"))).toBe(true);
  });

  test("update bumps the version and links parent", () => {
    const pvc = new PromptVersionControl({ storagePath: dir });
    const prompt = pvc.createPrompt("p", "v1");
    const v2 = pvc.update(prompt.id, "v2", "tighten wording");
    const v3 = pvc.update(prompt.id, "v3", "more context");

    expect(v2.version).toBe(2);
    expect(v2.parentId).toBe(pvc.getVersion(prompt.id, 1)!.id);
    expect(v3.version).toBe(3);
    expect(pvc.getPrompt(prompt.id)!.currentVersion).toBe(3);
    expect(pvc.getVersionHistory(prompt.id)).toHaveLength(3);
  });

  test("update on unknown prompt throws", () => {
    const pvc = new PromptVersionControl({ storagePath: dir });
    expect(() => pvc.update("missing", "x", "m")).toThrow(/not found/);
  });

  test("rollback creates a new version with old content", () => {
    const pvc = new PromptVersionControl({ storagePath: dir });
    const prompt = pvc.createPrompt("p", "original");
    pvc.update(prompt.id, "changed", "edit");
    const rolled = pvc.rollback(prompt.id, 1);

    expect(rolled.version).toBe(3);
    expect(rolled.content).toBe("original");
    expect(rolled.message).toMatch(/Rolled back to version 1/);
  });

  test("diff produces line-level changes between versions", () => {
    const pvc = new PromptVersionControl({ storagePath: dir });
    const prompt = pvc.createPrompt("p", "line one\nline two");
    pvc.update(prompt.id, "line one\nline three", "edit");

    const changes = pvc.diffVersions(prompt.id, 1, 2);
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.some((c) => c.added)).toBe(true);
    expect(changes.some((c) => c.removed)).toBe(true);
  });

  test("createBranch pins head to latest version and rejects duplicates", () => {
    const pvc = new PromptVersionControl({ storagePath: dir });
    const prompt = pvc.createPrompt("p", "v1");
    const latest = pvc.getLatestVersion(prompt.id)!;
    const branch = pvc.createBranch(prompt.id, "experiment");

    expect(branch.name).toBe("experiment");
    expect(branch.headVersionId).toBe(latest.id);
    expect(pvc.listBranches(prompt.id)).toHaveLength(1);
    expect(() => pvc.createBranch(prompt.id, "experiment")).toThrow(/already exists/);
  });

  test("state survives a reload from disk", () => {
    const pvc = new PromptVersionControl({ storagePath: dir });
    const prompt = pvc.createPrompt("persist", "content-a");
    pvc.update(prompt.id, "content-b", "second");
    pvc.createBranch(prompt.id, "b1");

    const pvc2 = new PromptVersionControl({ storagePath: dir });
    expect(pvc2.getPrompt(prompt.id)!.currentVersion).toBe(2);
    expect(pvc2.getVersion(prompt.id, 2)!.content).toBe("content-b");
    expect(pvc2.listBranches(prompt.id)).toHaveLength(1);
  });

  test("prompts.json content is readable JSON", () => {
    const pvc = new PromptVersionControl({ storagePath: dir });
    pvc.createPrompt("named", "c");
    const raw = JSON.parse(readFileSync(join(dir, "prompts.json"), "utf-8"));
    expect(Object.values(raw as Record<string, { name: string }>).some((p) => p.name === "named")).toBe(true);
  });
});
