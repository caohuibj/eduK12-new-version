import React, { useEffect, useState } from 'react'
import { enumerationGeometry, readEnumerationViewport, type EnumerationCalibration as Calibration, type EnumerationRecipe } from './display'

export function EnumerationCalibration({ recipe, onConfirm }: { recipe: EnumerationRecipe; onConfirm: (value: Calibration) => void }) {
  const [reference, setReference] = useState(190)
  const [distance, setDistance] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [viewport, setViewport] = useState(readEnumerationViewport)
  useEffect(() => {
    const changed = () => { setViewport(readEnumerationViewport()); setConfirmed(false) }
    window.addEventListener('resize', changed)
    window.visualViewport?.addEventListener('resize', changed)
    return () => { window.removeEventListener('resize', changed); window.visualViewport?.removeEventListener('resize', changed) }
  }, [])
  const calibration: Calibration = {
    id: 'screen-setup', source: 'self_reported_ruler_and_distance', referenceMm: 50, referenceCssPx: reference,
    viewingDistanceMm: Number(distance) * 10, viewportWidthCssPx: viewport.width, viewportHeightCssPx: viewport.height,
    devicePixelRatio: viewport.dpr, visualViewportScale: viewport.scale,
  }
  const valid = Number.isFinite(calibration.viewingDistanceMm) && calibration.viewingDistanceMm > 0
  const geometry = enumerationGeometry(calibration, recipe)
  const resolvable = geometry.fieldCssPx * viewport.dpr >= recipe.mask.columns && geometry.dotCssPx * viewport.dpr >= 1
  const fits = reference <= viewport.width - 40 && geometry.fieldCssPx + 2 <= Math.min(640, viewport.width - 40, viewport.height - 220)
    && Math.ceil(geometry.fieldCssPx * viewport.dpr) <= 4096
  return <section className="enum-reading"><h2>确认屏幕尺寸和观看距离</h2>
    <p>准备一把实体尺，把设备放稳。调节滑杆，直到屏幕上的线段用尺量正好是5厘米。需要时可请老师或同伴帮忙。</p>
    <div style={{width: reference, height: 14, border: 'solid #1f2937', borderWidth: '0 2px 2px', margin: '28px 0'}} aria-hidden="true"/>
    <label>调整5厘米线段<input type="range" min="50" max={Math.max(50, Math.min(360, viewport.width - 40))} step="0.5" value={reference} onChange={e => { setReference(Number(e.target.value)); setConfirmed(false) }}/></label>
    <p>量一下眼睛到屏幕的距离，用厘米填写。例如量到40厘米，就填写40。</p>
    <label>眼睛到屏幕的距离（厘米）<input type="number" step="any" min="0" inputMode="decimal" value={distance} onChange={e => { setDistance(e.target.value); setConfirmed(false) }}/></label>
    <p><label><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>我已实际测量，并会保持这个观看距离。</label></p>
    {valid && !resolvable && <p role="alert">按这个距离计算，屏幕像素不足以显示纹理。请重新测量眼睛到屏幕的厘米数。</p>}
    {valid && !fits && <p role="alert">这个观看距离所需的显示区域超出屏幕。请换用更大的屏幕或重新测量合适距离。</p>}
    <button disabled={!valid || !confirmed || !fits || !resolvable} onClick={() => onConfirm(calibration)}>确认校准</button>
  </section>
}
