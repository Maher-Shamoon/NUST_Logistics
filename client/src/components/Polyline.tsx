import { useEffect } from "react";
import { useMap, useMapsLibrary } from "@vis.gl/react-google-maps";

interface PolylineProps {
  /** Encoded Google polyline string (precision 5). */
  encodedPath: string;
  strokeColor?: string;
  strokeOpacity?: number;
  strokeWeight?: number;
}

export function Polyline({
  encodedPath,
  strokeColor = "#5eead4",
  strokeOpacity = 0.7,
  strokeWeight = 3,
}: PolylineProps): null {
  const map = useMap();
  const geometry = useMapsLibrary("geometry");
  const maps = useMapsLibrary("maps");

  useEffect(() => {
    if (!map || !geometry || !maps || !encodedPath) return;
    const path = geometry.encoding.decodePath(encodedPath);
    const line = new maps.Polyline({
      path,
      strokeColor,
      strokeOpacity,
      strokeWeight,
      map,
    });
    return () => {
      line.setMap(null);
    };
  }, [map, geometry, maps, encodedPath, strokeColor, strokeOpacity, strokeWeight]);

  return null;
}
