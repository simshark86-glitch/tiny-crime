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

// car: { x, y, fwd: [fx, fy], right: [rx, ry], halfLength, halfWidth, perimeter, vel? }
// vel (facoltativa): velocità nel mondo [vx, vy]. Se c'è, tra i lati vicini
// si preferisce quello che riporta l'auto da dove è arrivata: in un muro
// sottile, a velocità alta, il lato "più vicino" può essere quello oltre il
// muro e l'auto lo attraverserebbe.
function collideCarPolygon(car, poly) {
  let best = null;
  let bestDepth = 0;
  let bestPoint = null;
  // 1.0.0 — punto d'urto: centro della zona di contatto (media dei punti
  // dentro), non il primo angolo più profondo. Un muso che prende un muro
  // di petto ha il contatto in mezzo e non gira a caso; una fiancata contro
  // un'altra auto ha il contatto dove le lamiere si toccano davvero.
  let sumX = 0;
  let sumY = 0;
  let sumW = 0;
  const vel = car.vel;
  const vLen = vel ? Math.hypot(vel[0], vel[1]) : 0;
  const useVel = vLen > 3 && Number.isFinite(vLen);
  const vx = useVel ? vel[0] / vLen : 0;
  const vy = useVel ? vel[1] / vLen : 0;

  // 0.8.0 — Scarto veloce: se il riquadro dell'auto e quello dell'edificio
  // non si toccano, niente da fare (si evitano i test punto per punto).
  const per = car.perimeter || [];
  if (per.length && poly.length) {
    let cMinX = Infinity;
    let cMinY = Infinity;
    let cMaxX = -Infinity;
    let cMaxY = -Infinity;
    for (const [cx, cy] of per) {
      if (cx < cMinX) cMinX = cx;
      if (cx > cMaxX) cMaxX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cy > cMaxY) cMaxY = cy;
    }
    const pb = poly.bbox || bboxOf(poly);
    if (Number.isFinite(cMinX) && !bboxIntersects({ minX: cMinX, minY: cMinY, maxX: cMaxX, maxY: cMaxY }, pb, 0.05)) return null;
  }

  // 1) Punti del perimetro dell'auto dentro l'edificio: spingi fuori verso il lato più vicino.
  for (const [cx, cy] of car.perimeter) {
    if (!pointInPolygon(cx, cy, poly)) continue;
    let minD2 = Infinity;
    let push = null;
    let backD2 = Infinity; // lato più vicino che spinge contro la corsa
    let backPush = null;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [qx, qy] = closestPointOnSegment(cx, cy, poly[j][0], poly[j][1], poly[i][0], poly[i][1]);
      const d2 = (qx - cx) ** 2 + (qy - cy) ** 2;
      if (d2 < minD2) {
        minD2 = d2;
        push = [qx - cx, qy - cy];
      }
      if (useVel && d2 > 1e-8) {
        const along = ((qx - cx) * vx + (qy - cy) * vy) / Math.sqrt(d2);
        if (along < -0.1 && d2 < backD2) {
          backD2 = d2;
          backPush = [qx - cx, qy - cy];
        }
      }
    }
    // Il lato più vicino spinge in avanti, nel verso della corsa, ma il punto
    // è entrato da meno di 60 cm dall'altra parte: è un muro sottile appena
    // toccato, si torna indietro invece di passarci attraverso. (Un veicolo
    // che tampona ha l'altro lato a metri di distanza: lì non cambia nulla.)
    if (push && backPush && minD2 > 1e-8 && backD2 < 0.36) {
      const along = (push[0] * vx + push[1] * vy) / Math.sqrt(minD2);
      if (along > 0.3) {
        minD2 = backD2;
        push = backPush;
      }
    }
    const depth = Math.sqrt(minD2);
    if (push) {
      const w = depth + 0.02; // i punti più dentro pesano di più
      sumX += cx * w;
      sumY += cy * w;
      sumW += w;
    }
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
    // 0.8.0 — Pilastro preso col muso andando dritti: lo spigolo è entrato
    // dal davanti, quindi si torna indietro anche se il fianco è appena più
    // vicino (prima l'auto veniva spostata di lato e "scivolava" attorno).
    let preferFwd = penF < penR;
    if (!preferFwd && useVel && penF < penR * 1.6) {
      const vF = vx * car.fwd[0] + vy * car.fwd[1];
      if (Math.abs(vF) > 0.8 && lf * vF > 0) preferFwd = true;
    }
    if (preferFwd) {
      depth = penF;
      const s = lf > 0 ? -1 : 1;
      push = [car.fwd[0] * depth * s, car.fwd[1] * depth * s];
    } else {
      depth = penR;
      const s = lr > 0 ? -1 : 1;
      push = [car.right[0] * depth * s, car.right[1] * depth * s];
    }
    sumX += px * (depth + 0.02);
    sumY += py * (depth + 0.02);
    sumW += depth + 0.02;
    if (depth > bestDepth) {
      bestDepth = depth;
      best = push;
      bestPoint = [px, py];
    }
  }

  if (!best) return null;
  if (sumW > 0 && Number.isFinite(sumX) && Number.isFinite(sumY)) bestPoint = [sumX / sumW, sumY / sumW];
  // un filo in più, così al passo dopo l'auto è davvero fuori
  const len = Math.hypot(best[0], best[1]) || 1;
  const k = (len + 0.01) / len;
  // normal: direzione (unitaria) in cui l'auto viene spinta fuori
  return { mtv: [best[0] * k, best[1] * k], depth: bestDepth, point: bestPoint, normal: [best[0] / len, best[1] / len] };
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

// 1.1.0 — Binari sotto l'auto (0..1) per l'aderenza (CarPhysics.onRails).
// rails: elenco { pts: [[x,y],...], type } (world.data.rails, la linea di
// mezzo del binario). Conta di più guidando lungo il binario (le ruote stanno
// sull'acciaio e nelle gole) che attraversandolo di traverso (un attimo).
function railsAt(x, y, theta, rails) {
  if (!rails || !rails.length || !Number.isFinite(x) || !Number.isFinite(y)) return 0;
  const fx = Math.sin(theta || 0);
  const fy = Math.cos(theta || 0);
  let best = 0;
  for (const r of rails) {
    const pts = r && r.pts;
    if (!pts || pts.length < 2) continue;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      if ((ax - x > 40 && bx - x > 40) || (x - ax > 40 && x - bx > 40)) continue;
      if ((ay - y > 40 && by - y > 40) || (y - ay > 40 && y - by > 40)) continue;
      const [qx, qy] = closestPointOnSegment(x, y, ax, ay, bx, by);
      const d = Math.hypot(qx - x, qy - y);
      if (d > 1.6) continue;
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const along = Math.abs(((bx - ax) * fx + (by - ay) * fy) / len); // 1 = lungo il binario
      const k = (1 - d / 1.6) * (0.35 + 0.65 * along * along);
      if (k > best) best = k;
    }
  }
  return Math.max(0, Math.min(1, best));
}

window.CollisionUtils = { collideCarPolygon, bboxOf, bboxIntersects, railsAt };
