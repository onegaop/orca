import Svg, { Path, type PathProps, type SvgProps } from 'react-native-svg'

/** A string is a path drawn with the default stroke; an object overrides it for one layer. */
export type MobileIconLayer = string | Readonly<PathProps & { d: string }>

export type MobileIconProps = SvgProps & { size?: number | string }

// Hugeicons are drawn on a 24 px grid for a 1.5 stroke; one weight keeps every screen consistent.
const STROKE = {
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round'
} as const

export function mobileIcon(name: string, ...layers: MobileIconLayer[]) {
  const paths = layers.map((layer) => (typeof layer === 'string' ? { d: layer } : layer))
  function Icon({
    size = 24,
    color,
    fill = 'none',
    strokeWidth: _strokeWidth,
    children,
    ...rest
  }: MobileIconProps) {
    return (
      <Svg {...rest} width={size} height={size} viewBox="0 0 24 24" color={color} fill="none">
        {paths.map((path) => (
          <Path key={path.d} {...STROKE} fill={fill} {...path} />
        ))}
        {children}
      </Svg>
    )
  }
  Icon.displayName = name
  return Icon
}
