// Greedy screen-space grouping: each point joins the first group whose anchor is closer than `radius` px.
export function groupPoints(points, radius) {
  const groups = [];
  for (const p of points) {
    const g = groups.find(([a]) => Math.hypot(a.x - p.x, a.y - p.y) < radius);
    if (g) g.push(p);
    else groups.push([p]);
  }
  return groups;
}
