import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import Papa from 'papaparse'
import type { FeatureCollection, Point } from 'geojson'
import 'leaflet/dist/leaflet.css'
import locationCsvUrl from '../../data/location.csv?url'

type LocationCsvRow = {
  시설명: string
  시도명: string
  시군구명: string
  소재지도로명주소: string
  소재지지번주소: string
  위도: string
  경도: string
  설치장소설명: string
  평일운영시작시각: string
  평일운영종료시각: string
  동시사용가능대수: string
  휴대전화충전가능여부: string
  관리기관명: string
  관리기관전화번호: string
}

type StationProperties = {
  name: string
  region: string
  district: string
  address: string
  locationDescription: string
  weekdayHours: string
  capacity: string
  phoneCharging: string
  organization: string
  phone: string
}

type StationCollection = FeatureCollection<Point, StationProperties>

const KOREA_CENTER: L.LatLngExpression = [36.35, 127.8]
const EMPTY_COLLECTION: StationCollection = { type: 'FeatureCollection', features: [] }

function parseLocationCsv(csv: string) {
  const result = Papa.parse<LocationCsvRow>(csv, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => header.trim(),
    transform: (value) => value.trim(),
  })
  let invalidCoordinateCount = 0
  const features: StationCollection['features'] = []

  result.data.forEach((row, index) => {
    const latitude = Number(row.위도)
    const longitude = Number(row.경도)
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
      invalidCoordinateCount += 1
      return
    }
    features.push({
      type: 'Feature',
      id: index,
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: {
        name: row.시설명 || '이름 없는 충전소',
        region: row.시도명 || '지역 미상',
        district: row.시군구명 || '',
        address: row.소재지도로명주소 || row.소재지지번주소 || '',
        locationDescription: row.설치장소설명 || '',
        weekdayHours: row.평일운영시작시각 && row.평일운영종료시각 ? `${row.평일운영시작시각} ~ ${row.평일운영종료시각}` : '',
        capacity: row.동시사용가능대수 || '',
        phoneCharging: row.휴대전화충전가능여부 || '',
        organization: row.관리기관명 || '',
        phone: row.관리기관전화번호 || '',
      },
    })
  })

  return {
    collection: { type: 'FeatureCollection', features } as StationCollection,
    invalidCoordinateCount,
    parseErrorCount: result.errors.length,
  }
}

function createPopup(properties: StationProperties) {
  const popup = document.createElement('div')
  popup.className = 'station-popup'
  const title = document.createElement('strong')
  title.textContent = properties.name
  popup.appendChild(title)

  const rows: Array<[string, string]> = [
    ['주소', properties.address],
    ['설치 위치', properties.locationDescription],
    ['평일 운영', properties.weekdayHours],
    ['동시 사용', properties.capacity ? `${properties.capacity}대` : '정보 없음'],
    ['휴대전화 충전', properties.phoneCharging === 'Y' ? '가능' : '불가'],
    ['관리기관', properties.organization],
    ['전화', properties.phone],
  ]
  rows.forEach(([label, value]) => {
    if (!value) return
    const row = document.createElement('p')
    const labelElement = document.createElement('span')
    labelElement.textContent = `${label} `
    row.append(labelElement, document.createTextNode(value))
    popup.appendChild(row)
  })
  return popup
}

export function ChargingStationMapPage() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const stationLayerRef = useRef<L.GeoJSON | null>(null)
  const [selectedRegion, setSelectedRegion] = useState('전체')
  const [parsedData, setParsedData] = useState({ collection: EMPTY_COLLECTION, invalidCoordinateCount: 0, parseErrorCount: 0 })
  const [dataLoading, setDataLoading] = useState(true)
  const [dataError, setDataError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetch(locationCsvUrl, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`CSV 파일을 불러오지 못했습니다. (${response.status})`)
        return response.text()
      })
      .then((csv) => setParsedData(parseLocationCsv(csv)))
      .catch((error) => {
        if (error instanceof DOMException && error.name === 'AbortError') return
        setDataError(error instanceof Error ? error.message : 'CSV 데이터를 처리하지 못했습니다.')
      })
      .finally(() => { if (!controller.signal.aborted) setDataLoading(false) })
    return () => controller.abort()
  }, [])

  const regions = useMemo(() => ['전체', ...Array.from(new Set(parsedData.collection.features.map((feature) => feature.properties.region))).sort((a, b) => a.localeCompare(b, 'ko'))], [parsedData])

  const visibleCollection = useMemo<StationCollection>(() => ({
    type: 'FeatureCollection',
    features: selectedRegion === '전체' ? parsedData.collection.features : parsedData.collection.features.filter((feature) => feature.properties.region === selectedRegion),
  }), [parsedData, selectedRegion])

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return
    const map = L.map(mapContainerRef.current, { center: KOREA_CENTER, zoom: 7, minZoom: 6 })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map)
    mapRef.current = map
    window.setTimeout(() => map.invalidateSize(), 0)

    return () => {
      map.remove()
      mapRef.current = null
      stationLayerRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    stationLayerRef.current?.remove()
    const layer = L.geoJSON(visibleCollection, {
      pointToLayer: (_feature, latlng) => L.circleMarker(latlng, {
        radius: 7,
        color: '#0c5735',
        weight: 2,
        fillColor: '#20a765',
        fillOpacity: 0.82,
      }),
      onEachFeature: (feature, featureLayer) => featureLayer.bindPopup(createPopup(feature.properties)),
    }).addTo(map)
    stationLayerRef.current = layer
    const bounds = layer.getBounds()
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [28, 28], maxZoom: 14 })
    else map.setView(KOREA_CENTER, 7)
  }, [visibleCollection])

  return (
    <main className="station-map-page">
      <aside className="station-filter-panel">
        <p className="eyebrow">ACCESSIBLE MAP</p>
        <h1>전국 전동휠체어<br />급속충전기 위치</h1>
        <p className="station-filter-description">지역을 선택하면 해당 지역의 충전기만 지도에 표시됩니다.</p>
        <label htmlFor="station-region">지역 선택</label>
        <select id="station-region" value={selectedRegion} onChange={(event) => setSelectedRegion(event.target.value)} disabled={dataLoading || Boolean(dataError)}>
          {regions.map((region) => <option value={region} key={region}>{region}</option>)}
        </select>
        <div className="station-count"><strong>{visibleCollection.features.length.toLocaleString('ko-KR')}</strong><span>{dataLoading ? '데이터 읽는 중' : '개 위치 표시 중'}</span></div>
        {dataError && <p className="station-data-error" role="alert">{dataError}</p>}
        {(parsedData.invalidCoordinateCount > 0 || parsedData.parseErrorCount > 0) && <p className="station-data-note">좌표가 없거나 올바르지 않은 {parsedData.invalidCoordinateCount.toLocaleString('ko-KR')}개 행은 제외했습니다.</p>}
        <p className="station-coordinate-note">좌표계 <strong>EPSG:4326</strong><br />GeoJSON: [경도, 위도]</p>
      </aside>
      <section className="station-map-panel" aria-label="전국 전동휠체어 급속충전기 지도">
        <div className="station-map" ref={mapContainerRef} />
      </section>
    </main>
  )
}
