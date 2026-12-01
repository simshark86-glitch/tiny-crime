// ============================================================================
// A PIEDI — si scende dall'auto (tasto V da fermi), si cammina (W/S avanti e
// indietro, A/D gira, Maiuscole corre) e si risale sulla propria auto o su
// un'altra ferma lì accanto. Non si attraversano i palazzi.
// ============================================================================

(function () {
  function create(ctx) {
    const { map, origin, getCar3d, buildingsNear } = ctx;
    let active = false;
    let mesh = null;
    const me = { x: 0, y: 0, heading: 0, speed: 0 };
    let hooked = false;
    let camHeading = 0;

    function hook() {
      if (hooked) return true;
      const c3 = getCar3d();
      if (!c3 || !c3.scene()) return false;
      c3.addUpdater((dt, pose) => {
        if (!mesh) return;
        mesh.root.visible = active;
        if (!active) return;
        mesh.root.position.set(me.x - pose.x, 0, me.y - pose.y);
        mesh.root.rotation.y = me.heading;
        mesh.anim(dt, me.speed);
      });
      hooked = true;
      return true;
    }

    function blocked(x, y) {
      for (const b of buildingsNear({ minX: x - 0.5, minY: y - 0.5, maxX: x + 0.5, maxY: y + 0.5 })) {
        if (window.World.pointInPolygon(x, y, b.ring)) return true;
      }
      return false;
    }

    return {
      get active() {
        return active;
      },
      get pos() {
        return me;
      },
      // Scende accanto all'auto (lato sinistro, quello di chi guida).
      start(x, y, heading) {
        if (!hook()) return false;
        if (!mesh) {
          mesh = window.Meshes.person({ shirt: 0x2b3f66 });
          getCar3d().scene().add(mesh.root);
        }
        const left = [-Math.cos(heading), Math.sin(heading)];
        let px = x + left[0] * 1.6;
        let py = y + left[1] * 1.6;
        if (blocked(px, py)) {
          px = x - left[0] * 1.6;
          py = y - left[1] * 1.6;
        }
        me.x = px;
        me.y = py;
        me.heading = heading;
        me.speed = 0;
        camHeading = (heading * 180) / Math.PI;
        active = true;
        getCar3d().setViewCenter([me.x, me.y]);
        return true;
      },
      stop() {
        active = false;
        const c3 = getCar3d();
        if (c3) c3.setViewCenter(null);
      },
      // keys: tasti premuti; touch: { steer, throttle } dai comandi sullo schermo
      update(dt, input, run) {
        if (!active) return;
        me.heading += input.steer * 2.6 * dt;
        const target = input.throttle > 0 ? (run ? 6 : 1.7) : input.throttle < 0 || input.brake > 0 ? -1.2 : 0;
        me.speed += (target - me.speed) * Math.min(1, 8 * dt);
        const nx = me.x + Math.sin(me.heading) * me.speed * dt;
        const ny = me.y + Math.cos(me.heading) * me.speed * dt;
        if (!blocked(nx, ny)) {
          me.x = nx;
          me.y = ny;
        } else if (!blocked(nx, me.y)) {
          me.x = nx;
        } else if (!blocked(me.x, ny)) {
          me.y = ny;
        }
        const c3 = getCar3d();
        if (c3) c3.setViewCenter([me.x, me.y]);
      },
      // Telecamera dietro la persona, più vicina che in auto.
      camera(dt) {
        const target = (me.heading * 180) / Math.PI;
        const diff = ((target - camHeading + 540) % 360) - 180;
        camHeading = (camHeading + diff * Math.min(1, 4 * dt) + 360) % 360;
        const h = (camHeading * Math.PI) / 180;
        map.jumpTo({
          center: origin.toLngLat(me.x + Math.sin(h) * 2.5, me.y + Math.cos(h) * 2.5),
          bearing: camHeading,
          zoom: 21.3,
          pitch: 68,
        });
      },
      get speedKmh() {
        return Math.abs(me.speed) * 3.6;
      },
    };
  }

  window.OnFoot = { create };
})();
