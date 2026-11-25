import Link from "next/link"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Logo } from "@/components/logo"

export default function InvitePage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-muted/30 p-4">
      <Logo />
      <Card className="w-full max-w-md text-center">
        <CardHeader className="items-center">
          <Avatar className="mx-auto size-14"><AvatarFallback>SA</AvatarFallback></Avatar>
          <CardTitle className="pt-2">Join Suncoast Agency</CardTitle>
          <CardDescription>Ryan Ellenburg invited you to join as a <Badge variant="secondary">Chatter</Badge></CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          You&apos;ll get access to <span className="font-medium text-foreground">Ava Monroe</span> and <span className="font-medium text-foreground">Luna Hart</span>.
        </CardContent>
        <CardFooter className="flex-col gap-2">
          <Button className="w-full" asChild><Link href="/signup">Accept invite</Link></Button>
          <Button className="w-full" variant="ghost" asChild><Link href="/">Decline</Link></Button>
        </CardFooter>
      </Card>
    </div>
  )
}
