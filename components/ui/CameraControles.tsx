import React, { useEffect, useState } from 'react';
import { SwitchCamera } from 'lucide-react';
import { aplicarZoom, camerasTraseiras, zoomDe, type ZoomInfo } from '../../services/barcodeScanner';

// camera-perto-v1: zoom (1x/2x/3x, só o que o celular permite) e "Trocar câmera" (outra lente traseira) por cima do vídeo.
export function CameraControles({ stream, onTrocar }: { stream: MediaStream | null; onTrocar: (deviceId: string) => void }) {
  const [zoom, setZoom] = useState<ZoomInfo | null>(null);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => { setZoom(zoomDe(stream)); void camerasTraseiras().then(setCams); }, [stream]);
  const atualId = stream?.getVideoTracks()[0]?.getSettings().deviceId;
  const niveis = zoom ? [1, 2, 3].filter(n => n >= zoom.min - 0.01 && n <= zoom.max + 0.01) : [];
  return (
    <div className="pointer-events-auto absolute inset-x-0 bottom-2 flex items-center justify-center gap-2" data-camera-controles>
      {niveis.length > 1 && niveis.map(n => (
        <button key={n} type="button" onClick={() => { void aplicarZoom(stream, n).then(() => setZoom(z => (z ? { ...z, atual: n } : z))); }}
          className={`h-10 min-w-[44px] rounded-full px-3 text-sm font-bold ${Math.abs((zoom?.atual || 1) - n) < 0.2 ? 'bg-yellow-400 text-black' : 'bg-black/60 text-white'}`}>{n}x</button>
      ))}
      {cams.length > 1 && (
        <button type="button" onClick={() => { const i = cams.findIndex(c => c.deviceId === atualId); onTrocar(cams[(i + 1) % cams.length].deviceId); }}
          className="flex h-10 items-center gap-1 rounded-full bg-black/60 px-3 text-sm font-semibold text-white" title="Trocar câmera"><SwitchCamera size={18} /> Trocar</button>
      )}
    </div>
  );
}
