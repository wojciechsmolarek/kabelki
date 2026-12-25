'use client';

import 'leaflet/dist/leaflet.css';
import * as L from 'leaflet';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { topics, type Topic } from '@/lib/completeness';
import type { MapIssue, ProjectMap } from '@/lib/documentation-map';
import styles from './map.module.css';

const EMPTY = '#c0362c';
const REVIEW = '#b45309';
const COBALT = '#2f4fd0';
const TRASS = '#8a94a6';
const TRENCH = '#0891b2';
const DUCT = '#2563eb';
const PHOTO = '#2563eb';

const shortFid = (fid: string) =>
  fid.length > 18 ? `${fid.slice(0, 8)}…${fid.slice(-6)}` : fid;
const intervalText = (f: MapIssue) =>
  f.from != null
    ? `${f.from.toFixed(1)}–${f.to?.toFixed(1) ?? '?'} m`
    : 'punkt';
const stateText = (f: MapIssue) =>
  f.state === 'empty'
    ? 'Bez zdjęć w pobliżu'
    : 'Brak zdjęcia oznaczonego jako pomiar';

function issueKey(i: MapIssue) {
  return `${i.topic}|${i.fid}|${i.from ?? '-'}`;
}

export default function MapWorkspace({ data }: { data: ProjectMap }) {
  const mapEl = useRef<HTMLDivElement>(null);
  const detailEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const lineLayers = useRef<Record<string, L.Polyline>>({});
  const overlay = useRef<L.LayerGroup | null>(null);
  const osmLayer = useRef<L.TileLayer | null>(null);
  const [topic, setTopic] = useState<Topic | 'all'>('all');
  const [state, setState] = useState<'all' | 'empty' | 'review'>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [layersOn, setLayersOn] = useState({ trass: true, trench: true, duct: true });
  const [osm, setOsm] = useState(false);

  const filtered = useMemo(
    () =>
      data.issues.filter(
        (i) =>
          (topic === 'all' || i.topic === topic) &&
          (state === 'all' || i.state === state),
      ),
    [data, topic, state],
  );
  const selectedIssue = filtered.find((i) => issueKey(i) === selected) ?? null;
  const usedTopics = useMemo(
    () => [...new Set(data.issues.map((i) => i.topic))],
    [data],
  );
  const noGeom =
    data.issues.length === 0 &&
    Object.values(data.lines).every((l) => l.length === 0);

  // ---------- map lifecycle ----------
  useEffect(() => {
    const el = mapEl.current;
    if (!el) return;
    const map = L.map(el, {
      preferCanvas: true,
      maxZoom: 22,
      zoomControl: true,
      attributionControl: false,
    });
    mapRef.current = map;
    L.control.attribution({ prefix: false }).addTo(map);
    L.control.scale({ metric: true, imperial: false }).addTo(map);
    overlay.current = L.layerGroup().addTo(map);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // ---------- background lines (one multi-polyline per layer) ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const [key, layer] of Object.entries(lineLayers.current)) {
      map.removeLayer(layer);
      delete lineLayers.current[key];
    }
    const defs: [string, L.PolylineOptions][] = [
      ['trass', { color: TRASS, weight: 3, opacity: 0.75 }],
      ['trench_segmented', { color: TRENCH, weight: 2.5, opacity: 0.8, dashArray: '6 5' }],
      ['duct', { color: DUCT, weight: 2, opacity: 0.7 }],
    ];
    for (const [key, opts] of defs) {
      const shown =
        key === 'trass' ? layersOn.trass : key === 'trench_segmented' ? layersOn.trench : layersOn.duct;
      const path = data.lines[key as keyof typeof data.lines];
      if (shown && path.length) {
        lineLayers.current[key] = L.polyline(path, {
          ...opts,
          interactive: false,
        }).addTo(map);
      }
    }
  }, [data, layersOn]);

  // ---------- fit everything ----------
  const fitAll = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const latlngs: L.LatLngExpression[] = [];
    for (const l of Object.values(data.lines))
      for (const line of l) latlngs.push(...line);
    for (const i of data.issues) {
      latlngs.push(i.position);
      if (i.segment) latlngs.push(...i.segment);
    }
    if (latlngs.length) {
      map.fitBounds(L.latLngBounds(latlngs).pad(0.12), { maxZoom: 19 });
    }
  }, [data]);
  useEffect(() => {
    fitAll();
  }, [fitAll]);

  // ---------- issue overlays; selected drawn last so its photos stay on top ----------
  useEffect(() => {
    const map = mapRef.current;
    const group = overlay.current;
    if (!map || !group) return;
    group.clearLayers();
    const draw = (issue: MapIssue, isSel: boolean) => {
      const color = issue.state === 'empty' ? EMPTY : REVIEW;
      if (isSel) {
        L.circleMarker(issue.position, {
          radius: 16,
          color: COBALT,
          weight: 3,
          fill: true,
          fillColor: COBALT,
          fillOpacity: 0.25,
          interactive: false,
        }).addTo(group);
      }
      if (issue.segment && issue.segment.length >= 2) {
        L.polyline(issue.segment, {
          color,
          weight: isSel ? 6 : 4,
          opacity: 0.9,
        })
          .addTo(group)
          .on('click', () => setSelected(issueKey(issue)));
      }
      L.circleMarker(issue.position, {
        radius: issue.segment ? 5 : 7,
        color,
        weight: 2,
        fill: true,
        fillColor: '#fff',
        fillOpacity: 0.9,
      })
        .addTo(group)
        .on('click', () => setSelected(issueKey(issue)));
      if (isSel) {
        for (const p of issue.photos) {
          L.circleMarker(p.position, {
            radius: 6,
            color: PHOTO,
            weight: 2,
            fill: true,
            fillColor: PHOTO,
            fillOpacity: 0.75,
          })
            .addTo(group)
            .on('click', () => {
              window.open(
                `/?rejon=${encodeURIComponent(p.areaId)}&zdjecie=${encodeURIComponent(p.id)}`,
                '_blank',
                'noreferrer',
              );
            });
        }
      }
    };
    const sel = filtered.find((i) => issueKey(i) === selected);
    for (const issue of filtered) {
      if (issue !== sel) draw(issue, false);
    }
    if (sel) draw(sel, true);
  }, [filtered, selected]);

  // ---------- same focus for canvas clicks as for list picks ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedIssue) return;
    if (selectedIssue.segment && selectedIssue.segment.length >= 2) {
      map.fitBounds(L.latLngBounds(selectedIssue.segment).pad(0.4), {
        maxZoom: 19,
        animate: false,
      });
    } else {
      map.setView(selectedIssue.position, 19, { animate: false });
    }
    detailEl.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedIssue]);

  // ---------- optional OSM base (explicit opt-in only) ----------
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (osm && !osmLayer.current) {
      osmLayer.current = L.tileLayer(
        'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        {
          maxNativeZoom: 19,
          maxZoom: 22,
          attribution:
            '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        },
      ).addTo(map);
    } else if (!osm && osmLayer.current) {
      map.removeLayer(osmLayer.current);
      osmLayer.current = null;
    }
  }, [osm]);

  const layerToggle = (k: keyof typeof layersOn) =>
    setLayersOn((s) => ({ ...s, [k]: !s[k] }));

  return (
    <div className={styles.body}>
      <div className={styles.mapWrap}>
        <div ref={mapEl} className={styles.map} data-testid="map-canvas" />
        {noGeom && (
          <p className={styles.noGeom} role="status">
            Brak geometrii do wyświetlenia.
          </p>
        )}
        <div className={styles.mapTools}>
          <button type="button" className={styles.toolBtn} onClick={fitAll}>
            Pokaż całość
          </button>
          <label className={styles.osmToggle}>
            <input
              type="checkbox"
              checked={osm}
              onChange={(e) => setOsm(e.target.checked)}
            />
            Podkład OpenStreetMap (zewnętrzny)
          </label>
        </div>
      </div>

      <aside className={styles.rail}>
        <p>
          <span className={styles.count}>{filtered.length}</span>{' '}
          <span className={styles.countLabel}>
            wskazań do kontroli ({data.issues.length} razem)
          </span>
        </p>

        <div className={styles.filters} role="group" aria-label="Filtruj wskazania">
          <button
            type="button"
            aria-pressed={topic === 'all'}
            onClick={() => setTopic('all')}
            className={styles.chip}
          >
            Wszystkie
          </button>
          {usedTopics.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={topic === t}
              onClick={() => setTopic(t)}
              className={styles.chip}
            >
              {topics[t]}
            </button>
          ))}
        </div>
        <div className={styles.filters} role="group" aria-label="Stan wskazań">
          <button
            type="button"
            aria-pressed={state === 'empty'}
            onClick={() => setState(state === 'empty' ? 'all' : 'empty')}
            className={`${styles.chip} ${styles.emptyChip}`}
          >
            Bez zdjęć w pobliżu
          </button>
          <button
            type="button"
            aria-pressed={state === 'review'}
            onClick={() => setState(state === 'review' ? 'all' : 'review')}
            className={`${styles.chip} ${styles.reviewChip}`}
          >
            Brak zdjęcia oznaczonego jako pomiar
          </button>
        </div>

        <div className={styles.layerToggles}>
          <label>
            <input type="checkbox" checked={layersOn.trass} onChange={() => layerToggle('trass')} />
            Trasy
          </label>
          <label>
            <input type="checkbox" checked={layersOn.trench} onChange={() => layerToggle('trench')} />
            Wykopy
          </label>
          <label>
            <input type="checkbox" checked={layersOn.duct} onChange={() => layerToggle('duct')} />
            Rury
          </label>
        </div>

        <p className={styles.note}>
          Wskazania do kontroli, nie potwierdzone braki. Zdjęcia wyszukiwane do
          5 m. Pomiary głębokości oceniane co {data.depthEvery} m. Odległości od
          początku trasy DeepUp.
          {data.unlocated > 0 &&
            ` ${data.unlocated} wskazań bez lokalizacji — nie pokazano na mapie.`}
        </p>
        <div className={styles.legend}>
          <span>
            <i className={styles.glyph} style={{ borderColor: TRASS }} />
            trasa
          </span>
          <span>
            <i className={`${styles.glyph} ${styles.dashed}`} style={{ borderColor: TRENCH }} />
            wykop
          </span>
          <span>
            <i className={styles.glyph} style={{ borderColor: DUCT }} />
            rura
          </span>
          <span>
            <i className={`${styles.glyph} ${styles.pt}`} style={{ borderColor: EMPTY }} />
            bez zdjęć
          </span>
          <span>
            <i className={`${styles.glyph} ${styles.pt}`} style={{ borderColor: REVIEW }} />
            bez zdjęcia pomiaru
          </span>
          <span>
            <i className={`${styles.glyph} ${styles.pt}`} style={{ borderColor: PHOTO }} />
            zdjęcie
          </span>
        </div>

        {selectedIssue ? (
          <div className={styles.detail} ref={detailEl}>
            <button type="button" className={styles.backBtn} onClick={() => setSelected(null)}>
              ← Wróć do listy
            </button>
            <p className={styles.detailTitle}>
              {topics[selectedIssue.topic]} · {stateText(selectedIssue)}
            </p>
            <dl>
              <dt>Obiekt (fid)</dt>
              <dd>{selectedIssue.fid}</dd>
              {selectedIssue.label && (
                <>
                  <dt>Adres</dt>
                  <dd>{selectedIssue.label}</dd>
                </>
              )}
              <dt>Współrzędne</dt>
              <dd>
                {selectedIssue.position[0].toFixed(6)},{' '}
                {selectedIssue.position[1].toFixed(6)}
              </dd>
              {selectedIssue.from != null && (
                <>
                  <dt>Odcinek trasy</dt>
                  <dd>{intervalText(selectedIssue)}</dd>
                </>
              )}
            </dl>
            {selectedIssue.photos.length > 0 && (
              <>
                <p className={styles.countLabel}>Zdjęcia w pobliżu</p>
                <p className={styles.photoLinks}>
                  {selectedIssue.photos.map((p) => (
                    <a
                      key={p.id}
                      href={`/?rejon=${encodeURIComponent(p.areaId)}&zdjecie=${encodeURIComponent(p.id)}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {p.id.slice(0, 8)}
                      {p.category ? ` · ${p.category}` : ''}
                    </a>
                  ))}
                </p>
              </>
            )}
          </div>
        ) : (
          <ul className={styles.list}>
            {filtered.map((issue) => (
              <li key={issueKey(issue)}>
                <button
                  type="button"
                  onClick={() => setSelected(issueKey(issue))}
                  className={styles.item}
                >
                  <span className={`${styles.dot} ${styles[issue.state]}`} aria-hidden="true" />
                  <span className={styles.itemMeta}>
                    <span className={styles.itemTitle}>
                      {issue.label ?? shortFid(issue.fid)}
                    </span>
                    <span className={styles.itemSub}>
                      {topics[issue.topic]} · {stateText(issue)} ·{' '}
                      {intervalText(issue)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
            {filtered.length === 0 && (
              <li className={styles.note}>Brak wskazań dla wybranych filtrów.</li>
            )}
          </ul>
        )}
      </aside>
    </div>
  );
}
