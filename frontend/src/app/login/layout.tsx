export default function LoginLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Login page should not have auth guard
  return <>{children}</>;
}
