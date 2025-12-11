

export const Title = ({ title, removeMargin }: { title: string, removeMargin?: boolean }) => {
  return <p className={`text-3xl font-bold text-neutral-900 ${removeMargin ? 'mb-0' : 'mb-4'}`}>{title}</p>
}
