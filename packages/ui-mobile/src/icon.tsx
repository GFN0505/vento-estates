import { type ColorValue, useWindowDimensions } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

const shapes = {
  info: ["M12 11v6", "M12 7.5v.01"],
  good: ["M7.5 12.5l3 3 6-6.5"],
  danger: ["M12 7v6", "M12 16.5v.01"],
  warning: ["M12 3.5L22 20.5H2Z", "M12 10v4.5", "M12 17.5v.01"],
  back: ["M15 5l-7 7 7 7"],
  next: ["M9 5l7 7-7 7"],
} as const;
const inCircle: readonly string[] = ["info", "good", "danger"];

/** For decoration only. The words beside it say the same, and it grows with them. */
export function Icon({ name, colour }: { name: keyof typeof shapes; colour: ColorValue }) {
  const size = 22 * useWindowDimensions().fontScale;
  const line = { stroke: colour, strokeWidth: 2, strokeLinecap: "round" } as const;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {inCircle.includes(name) && <Circle cx={12} cy={12} r={10} {...line} />}
      {shapes[name].map((d) => (
        <Path key={d} d={d} strokeLinejoin="round" {...line} />
      ))}
    </Svg>
  );
}
