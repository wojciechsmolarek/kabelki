# DeepUp API — informacje o projekcie

## Uwierzytelnianie
- Token endpoint: `https://keycloak-u6430.vm.elestio.app/realms/deepup-production/protocol/openid-connect/token`
- Flow: OAuth2 `client_credentials` (client_id i client_secret w `.env.local` jako `DEEPUP_CLIENT_ID`/`DEEPUP_CLIENT_SECRET` — nie commitować)
- Token Bearer ważny 300 s, scope: `profile email`

## Endpointy API (bazowy URL: `https://api.deepup.io`)
| Endpoint | Opis | Status |
|---|---|---|
| `/layer/v1` | WFS 2.0 (GeoServer) — wszystkie warstwy GIS | działa |
| `/photo/v1/{fid}` | zdjęcie JPEG | działa |
| `/scan/v1/{fid}/top-down-view` | JSON z podpisanym URL do webp | działa |
| `/scan/v1/{fid}/hd-mesh` | JSON z podpisanymi URLami do plików PLY/mesh | działa |
| `/scandevices/v1` | info o skanerach | **401 — brak uprawnień org** |

## Użycie WFS
```
GET /layer/v1?request=GetFeature&typeNames=deepup:LAYER&outputformat=JSON&count=N
GET /layer/v1?request=GetCapabilities          # lista warstw (XML)
```
Filtrowanie: `cql_filter=...` (URL-encoded), `projectIds=uuid1,uuid2`.
CRS: EPSG:4326. Dokumentacja: PDF "DeepUp - Unified API Spec - V2" (w ~/Downloads).

## Warstwy (stan na 2026-11-28, projekt "Allinq | Roßleben | 06571", id `ad04071d-6b2c-4d49-ae20-ee2bb04a72e2`)
- photo/photo_v1: 14466, scan* (scan, scan_v1, scan_outline_v1, scan_scanner_trajectory_v1, scan_processed_trajectory_v1): 7276
- trass: 1515, trass_segmented: 10979, trench_segmented: 5893
- trass_depth: 8699, trass_width: 5278, trass_surface: 3195, trass_usage: 1774, trass_laying: 1347, trass_scan_date: 2297, trass_scan_device: 1687
- duct: 1913, duct_connector: 357, duct_direction: 614, duct_containment: 6
- network_node: 43, fitting: 1728, marker: 2967, address_point: 1389
- project_boundary: 1, issue: 0
