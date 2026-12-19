import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

test("Oliver Canvas has distinct cards, no overlaps and valid connections", () => {
  type Card = { id:string; x:number; y:number; width:number; height:number; text:string };
  const {nodes, edges}: {nodes:Card[]; edges:{id:string; fromNode:string; toNode:string}[]} =
    JSON.parse(readFileSync("Oliver.canvas","utf8"));
  const ids = new Set(nodes.map(node => node.id));
  expect(new Set([...nodes,...edges].map(item => item.id)).size).toBe(nodes.length + edges.length);
  expect(nodes.length).toBeGreaterThan(4);
  for (const [i,a] of nodes.entries()) {
    expect(a.text.trim()).toBeTruthy();
    for (const b of nodes.slice(i+1)) {
      expect(a.x+a.width <= b.x || b.x+b.width <= a.x || a.y+a.height <= b.y || b.y+b.height <= a.y).toBeTrue();
    }
  }
  for (const edge of edges) {
    expect(ids.has(edge.fromNode) && ids.has(edge.toNode)).toBeTrue();
  }
});
