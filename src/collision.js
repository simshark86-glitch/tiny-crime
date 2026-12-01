// ============================================================================
// COLLISIONI — auto (rettangolo orientato) contro sagome degli edifici
// (poligoni qualsiasi, anche concavi: a L, con rientranze, con passaggi).
// Si usano solo i lati veri della sagoma: un angolo dell'auto dentro
// l'edificio viene spinto fuori verso il lato più vicino, uno spigolo
// dell'edificio dentro l'auto spinge l'auto via dal lato più vicino.
// Restituisce lo spostamento minimo (MTV) che separa l'auto dall'edificio.
// ============================================================================

function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function closestPointOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return [ax + dx * t, ay + dy * t];
}

// car: { x, y, fwd: [fx, fy], right: [rx, ry], halfLength, halfWidth, perimeter }
function collideCarPolygon(car, poly) {
  let best = null;
  let bestDepth = 0;
  let bestPoint = null;

  // 1) Punti del perimetro dell'auto dentro l'edificio: spingi fuori verso il lato più vicino.
  for (const [cx, cy] of car.perimeter) {
    if (!pointInPolygon(cx, cy, poly)) continue;
    let minD2 = Infinity;
    let push = null;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [qx, qy] = closestPointOnSegment(cx, cy, poly[j][0], poly[j][1], poly[i][0], poly[i][1]);
      const d2 = (qx - cx) ** 2 + (qy - cy) ** 2;
      if (d2 < minD2) {
        minD2 = d2;
        push = [qx - cx, qy - cy];
      }
    }
    const depth = Math.sqrt(minD2);
    if (push && depth > bestDepth) {
      bestDepth = depth;
      best = push;
      bestPoint = [cx, cy];
    }
  }

  // 2) Spigoli dell'edificio dentro l'auto (es. un pilastro contro la fiancata).
  for (const [px, py] of poly) {
    const dx = px - car.x;
    const dy = py - car.y;
    const lf = dx * car.fwd[0] + dy * car.fwd[1];
    const lr = dx * car.right[0] + dy * car.right[1];
    const penF = car.halfLength - Math.abs(lf);
    const penR = car.halfWidth - Math.abs(lr);
    if (penF <= 0 || penR <= 0) continue;
    let push;
    let depth;
    if (penF < penR) {
      depth = penF;
      const s = lf > 0 ? -1 : 1;
      push = [car.fwd[0] * depth * s, car.fwd[1] * depth * s];
    } else {
      depth = penR;
      const s = lr > 0 ? -1 : 1;
      push = [car.right[0] * depth * s, car.right[1] * depth * s];
    }
    if (depth > bestDepth) {
      bestDepth = depth;
      best = push;
      bestPoint = [px, py];
    }
  }

  if (!best) return null;
  // un filo in più, così al passo dopo l'auto è davvero fuori
  const len = Math.hypot(best[0], best[1]) || 1;
  const k = (len + 0.01) / len;
  return { mtv: [best[0] * k, best[1] * k], depth: bestDepth, point: bestPoint };
}

function bboxOf(poly) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function bboxIntersects(a, b, margin) {
  return !(
    a.maxX + margin < b.minX ||
    a.minX - margin > b.maxX ||
    a.maxY + margin < b.minY ||
    a.minY - margin > b.maxY
  );
}

window.CollisionUtils = { collideCarPolygon, bboxOf, bboxIntersects };
