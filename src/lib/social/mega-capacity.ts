export const MEGA_GIB = 1024 ** 3;

export function megaBytesAvailable(node: { free: number; reserved: number; floor: number }): number {
  return Math.max(0, node.free - node.reserved - node.floor);
}

export function megaCapacityOrder<T extends {
  free: number | null;
  reserved: number | null;
  floor: number | null;
  used: number;
  fresh: boolean;
  agentVersion: number;
}>(nodes: T[], bytes: number): T[] {
  const measured = nodes.flatMap((node) => {
    if (!node.agentVersion || !node.fresh || node.free === null || node.reserved === null || node.floor === null) return [];
    const available = megaBytesAvailable({ free: node.free, reserved: node.reserved, floor: node.floor });
    return available >= bytes ? [{ node, available }] : [];
  });
  measured.sort((a, b) => b.available - a.available || a.node.used - b.node.used);
  const legacy = nodes.filter((node) => !node.agentVersion).sort((a, b) => a.used - b.used);
  return [...measured.map(({ node }) => node), ...legacy];
}
