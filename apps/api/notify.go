package main

import (
	"log"
	"net/http"
	"strings"
	"time"
)

// mailReady reports whether SMTP is set up. Every notification email is skipped
// when it isn't, so the app behaves exactly as before until SMTP_* is filled in.
func (s *Server) mailReady() bool {
	return s.cfg.SMTPHost != "" && s.cfg.SMTPUser != ""
}

// notifyMail sends a plain-text notification in the background. It never blocks
// the request and never fails it: when SMTP isn't configured it does nothing.
func (s *Server) notifyMail(to, subject, body string) {
	to = strings.TrimSpace(to)
	if to == "" || !s.mailReady() {
		return
	}
	go func() {
		select {
		case mailSlots <- struct{}{}:
			defer func() { <-mailSlots }()
		default:
			log.Printf("notification mail to %s dropped: too many in flight", to)
			return
		}
		if err := s.sendMail(to, subject, body); err != nil {
			log.Printf("notification mail to %s: %v", to, err)
		}
	}()
}

func displayName(name, email string) string {
	if n := strings.TrimSpace(name); n != "" {
		return n
	}
	return email
}

// welcomeMail greets a brand-new account.
func (s *Server) welcomeMail(name, email string) {
	s.notifyMail(email, "Welcome to OmniOFM CRM", "Hi "+displayName(name, email)+",\r\n\r\n"+
		"Your OmniOFM CRM account is ready.\r\n\r\n"+
		"Sign in: "+s.cfg.WebOrigin+"/login\r\n\r\n"+
		"If you didn't create this account, you can ignore this email.")
}

// signInMail tells a user about a successful sign-in (password or Google).
func (s *Server) signInMail(name, email, method string, r *http.Request) {
	s.notifyMail(email, "New sign-in to your OmniOFM CRM account", "Hi "+displayName(name, email)+",\r\n\r\n"+
		"We noticed a new sign-in to your OmniOFM CRM account.\r\n\r\n"+
		"Time: "+time.Now().UTC().Format("2006-01-02 15:04 UTC")+"\r\n"+
		"IP: "+clientIP(r)+"\r\n"+
		"Method: "+method+"\r\n\r\n"+
		"If this wasn't you, reset your password: "+s.cfg.WebOrigin+"/forgot-password")
}

// roleMail tells a member their workspace role changed.
func (s *Server) roleMail(name, email, workspace, slug, from, to, actor string) {
	s.notifyMail(email, "Your role in "+workspace+" changed", "Hi "+displayName(name, email)+",\r\n\r\n"+
		"Your role in \""+workspace+"\" was changed from "+from+" to "+to+" by "+actor+".\r\n\r\n"+
		"Open the workspace: "+s.cfg.WebOrigin+"/crm/"+slug)
}

// inviteMail sends the one-time invite link (the link is also still returned by the API).
func (s *Server) inviteMail(to, workspace, inviter, role, token string) {
	s.notifyMail(to, "You're invited to "+workspace+" on OmniOFM CRM", "Hi,\r\n\r\n"+
		inviter+" invited you to join \""+workspace+"\" on OmniOFM CRM as "+role+".\r\n\r\n"+
		"Accept the invite: "+s.inviteLink(token)+"\r\n\r\n"+
		"This link expires in 7 days. If you weren't expecting this, you can ignore this email.")
}

// signInMethod turns a Firebase provider id into something readable in the email.
func signInMethod(provider string) string {
	switch {
	case strings.Contains(provider, "google"):
		return "Google"
	case provider == "" || provider == "password":
		return "Password"
	default:
		return provider
	}
}
