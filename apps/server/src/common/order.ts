export function placed(ids: string[], moved: string, position: number): string[] {
  const others = ids.filter((id) => id !== moved)

  return others.toSpliced(position, 0, moved)
}
