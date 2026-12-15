/** The exported active and idle symbols use different stroke colors. */
export function DockIcon({
  destination,
  selected = false,
}: {
  destination: string;
  selected?: boolean;
}) {
  return (
    <img src={"/figma/master-" + destination + (selected ? "-selected" : "") + ".svg"} alt="" />
  );
}
