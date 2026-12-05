package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
)

type Config struct {
	Port          string
	WebOrigin     string
	DatabaseURL   string
	CookieSecure  bool
	EncryptionKey string
	FirebaseCreds string // path to service-account JSON
	FirebaseProj  string
	FirebaseEmail string
	FirebaseKey   string

	SMTPHost, SMTPPort, SMTPUser, SMTPPass, SMTPFrom string

	FanvueClientID      string
	FanvueSecret        string
	FanvueRedirect      string
	FanvueWebhookSecret string

	ChatbotURL    string
	ChatbotWebURL string
	ChatbotToken  string

	DiscordWebhook string // DISCORD_HANDOFF_WEBHOOK_URL: pilot handoff alerts (Ryan, 2026-11-27)
	QCWebhook      string // DISCORD_QC_WEBHOOK_URL: missed PPV follow-up and unattended new-subscriber alerts

	EntitlementURL string
	AdminOnly      bool // CRM_ADMIN_ONLY=true: first test, only owners and admins can open a workspace (Ryan, 2026-11-27)
	EntitlementKey string

	R2Account, R2Key, R2Secret, R2Bucket string
}

func loadConfig() Config {
	_ = godotenv.Load() // .env is optional (prod uses real env)
	c := Config{
		Port:                env("PORT", "4001"),
		WebOrigin:           strings.TrimRight(env("WEB_ORIGIN", "http://localhost:4100"), "/"),
		DatabaseURL:         os.Getenv("DATABASE_URL"),
		CookieSecure:        env("SESSION_COOKIE_SECURE", "true") == "true",
		EncryptionKey:       os.Getenv("TOKEN_ENCRYPTION_KEY"),
		FirebaseCreds:       os.Getenv("GOOGLE_APPLICATION_CREDENTIALS"),
		FirebaseProj:        os.Getenv("FIREBASE_PROJECT_ID"),
		FirebaseEmail:       os.Getenv("FIREBASE_CLIENT_EMAIL"),
		FirebaseKey:         strings.ReplaceAll(os.Getenv("FIREBASE_PRIVATE_KEY"), `\n`, "\n"),
		SMTPHost:            os.Getenv("SMTP_HOST"),
		SMTPPort:            env("SMTP_PORT", "587"),
		SMTPUser:            os.Getenv("SMTP_USER"),
		SMTPPass:            strings.ReplaceAll(os.Getenv("SMTP_PASS"), " ", ""),
		SMTPFrom:            os.Getenv("SMTP_FROM"),
		FanvueClientID:      os.Getenv("FANVUE_CLIENT_ID"),
		FanvueSecret:        os.Getenv("FANVUE_CLIENT_SECRET"),
		FanvueRedirect:      os.Getenv("FANVUE_REDIRECT_URI"),
		FanvueWebhookSecret: os.Getenv("FANVUE_WEBHOOK_SECRET"),
		ChatbotURL:          os.Getenv("CHATBOT_BASE_URL"),
		ChatbotWebURL:       strings.TrimRight(os.Getenv("CHATBOT_WEB_URL"), "/"),
		ChatbotToken:        os.Getenv("CHATBOT_SERVICE_TOKEN"),
		DiscordWebhook:      os.Getenv("DISCORD_HANDOFF_WEBHOOK_URL"),
		QCWebhook:           os.Getenv("DISCORD_QC_WEBHOOK_URL"),
		EntitlementURL:      os.Getenv("ENTITLEMENT_SERVICE_URL"),
		AdminOnly:           os.Getenv("CRM_ADMIN_ONLY") == "true",
		EntitlementKey:      os.Getenv("ENTITLEMENT_API_KEY"),
		R2Account:           os.Getenv("R2_ACCOUNT_ID"),
		R2Key:               os.Getenv("R2_ACCESS_KEY_ID"),
		R2Secret:            os.Getenv("R2_SECRET_ACCESS_KEY"),
		R2Bucket:            os.Getenv("R2_BUCKET"),
	}
	if c.DatabaseURL == "" {
		log.Fatal("DATABASE_URL is required")
	}
	return c
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

type Server struct {
	cfg  Config
	db   *pgxpool.Pool
	auth *FirebaseVerifier
	seal *Sealer
	hub  *Hub
	r2   *R2

	sessions  *ttlCache[User]        // session token hash -> user
	members   *ttlCache[Member]      // user id + ws slug -> membership
	settingsC *ttlCache[WsSettings]  // workspace id -> settings
	memBusy   sync.Map               // conversation id -> AI memory update running
	mediaC    *ttlCache[[]MediaItem] // fanvue message media links (they expire)
}

func main() {
	cfg := loadConfig()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := openDB(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("db: %v", err)
	}
	defer db.Close()
	if err := migrate(ctx, db); err != nil {
		log.Fatalf("migrate: %v", err)
	}
	fb, err := newFirebaseVerifier(ctx, cfg)
	if err != nil {
		log.Printf("firebase disabled (Google sign-in unavailable): %v", err)
		fb = nil
	}
	seal, err := newSealer(cfg.EncryptionKey)
	if err != nil {
		log.Fatal(err)
	}

	s := &Server{cfg: cfg, db: db, auth: fb, seal: seal, hub: newHub(), r2: newR2(cfg)}
	s.initCaches()
	go s.syncLoop(ctx)
	go s.resumeLoop(ctx)
	go s.autoTagLoop(ctx)
	go s.campaignLoop(ctx)
	go s.idleShiftLoop(ctx)
	go s.qcLoop(ctx)
	go s.pruneAICalls()

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           s.routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Minute, // large vault uploads
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 16,
	}
	go func() {
		log.Printf("api listening on :%s (fanvue=%v chatbot=%v r2=%v entitlement=%v)", cfg.Port,
			cfg.FanvueClientID != "", cfg.ChatbotToken != "", s.r2 != nil, cfg.EntitlementKey != "")
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	<-ctx.Done()
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	srv.Shutdown(shutdown)
}

func (s *Server) routes() http.Handler {
	r := chi.NewRouter()
	r.Use(recoverer, securityHeaders)

	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]any{"ok": true})
	})

	// Server-to-server / browser redirects: no Origin check, own verification.
	r.With(limitBody(1<<20), rateLimit(600, 200)).Post("/webhooks/fanvue", s.fanvueWebhook)
	r.With(limitBody(1<<20), rateLimit(60, 20)).Post("/webhooks/shkeeper", s.shkeeperWebhook)
	r.With(rateLimit(30, 20)).Get("/oauth/fanvue/callback", s.fanvueCallback)
	r.With(rateLimit(30, 20)).Get("/oauth/chatbot/callback", s.chatbotCallback)

	r.Route("/api/crm", func(r chi.Router) {
		r.Use(s.checkOrigin)

		// Public auth endpoints, strict rate limit.
		r.Group(func(r chi.Router) {
			r.Use(limitBody(1<<20), rateLimit(10, 20))
			r.Post("/auth/session", s.createSession)
			r.Post("/auth/register", s.register)
			r.Post("/auth/login", s.login)
			r.Post("/auth/forgot", s.forgotPassword)
			r.Post("/auth/reset", s.resetPassword)
			r.Post("/auth/verify", s.verifyEmail)
			r.Post("/auth/logout", s.logout)
			r.Get("/invites/{token}", s.getInvite)
			r.Post("/invites/{token}/decline", s.declineInvite)
		})

		// Everything else needs a valid session.
		r.Group(func(r chi.Router) {
			r.Use(rateLimit(300, 100), s.requireUser)
			r.With(limitBody(1<<20)).Get("/me", s.getMe)
			r.With(limitBody(1<<20)).Post("/auth/impersonate/exit", s.exitImpersonation)
			r.With(limitBody(1<<20), rateLimit(10, 5)).Post("/auth/verify/send", s.resendVerification)
			// Platform super admin (SUPER_ADMIN_EMAILS): all workspaces, not tied to a workspace role.
			r.Route("/admin", func(r chi.Router) {
				r.Use(s.requireSuperAdmin, limitBody(1<<20))
				r.Get("/ai/usage", s.aiUsage)
				r.Get("/ai/filters", s.aiFilters)
				r.Get("/ai/calls", s.aiCalls)
				r.Get("/ai/calls/{id}", s.aiCall)
				r.Get("/audit", s.auditList)
				r.Get("/audit/filters", s.auditFilters)
			})
			r.With(limitBody(1<<20), rateLimit(20, 10)).Post("/me/2fa/setup", s.twoFASetup)
			r.With(limitBody(1<<20), rateLimit(20, 10)).Post("/me/2fa/enable", s.twoFAEnable)
			r.With(limitBody(1<<20), rateLimit(20, 10)).Post("/me/2fa/disable", s.twoFADisable)
			r.With(limitBody(1<<20)).Post("/workspaces", s.createWorkspace)
			r.With(rateLimit(120, 30)).Get("/workspaces/check", s.checkSlug)
			r.With(limitBody(1<<20), rateLimit(10, 20)).Post("/invites/{token}/accept", s.acceptInvite)

			r.Route("/w/{ws}", func(r chi.Router) {
				r.Use(s.requireMember)
				r.Get("/stream", s.stream)
				r.Get("/notifications", s.listNotifications)
				r.Post("/notifications/read", s.readNotifications)

				// Vault upload has its own size limit.
				r.With(requireRole("management")).Post("/vault", s.uploadVault)

				r.Group(func(r chi.Router) {
					r.Use(limitBody(1 << 20))

					// Any member.
					r.Get("/", s.getWorkspace)
					r.Get("/members", s.listMembers)
					r.Delete("/members/{userId}", s.removeMember) // own rules inside (self-leave allowed)
					r.Get("/settings", s.getSettings)
					r.Get("/creators", s.listCreators)
					r.Get("/creators/{id}/persona", s.getPersona)
					r.Get("/conversations", s.listConversations)
					r.Get("/conversations/{id}", s.getConversation)
					r.Get("/conversations/{id}/extras", s.fanExtras)
					r.Get("/conversations/{id}/messages", s.olderMessages)
					r.Get("/conversations/{id}/messages/{mid}/media", s.messageMedia)
					r.Post("/conversations/{id}/messages", s.sendMessage)
					r.Get("/conversations/{id}/fanvue-media", s.convFanvueMedia)
					r.Get("/conversations/{id}/fanvue-notes", s.fanvueNotes)
					r.Put("/conversations/{id}/fanvue-notes", s.saveFanvueNotes)
					r.Post("/conversations/{id}/upload", s.uploadChatMedia)
					r.Post("/conversations/{id}/typing", s.typing)
					r.Patch("/conversations/{id}", s.updateConversation)
					r.Get("/vault", s.listVault)
					r.Get("/scripts", s.listScripts)
					r.Get("/gifs", s.listGifs)
					r.Post("/translate", s.translate)
					r.Post("/conversations/{id}/suggest", s.suggestReplies)
					r.Get("/conversations/{id}/memory", s.getMemory)
					r.Put("/conversations/{id}/memory", s.putMemory)
					r.Post("/conversations/{id}/memory/rebuild", s.rebuildMemory)
					r.Post("/shift", s.setShift)
					r.Post("/shift/ping", s.shiftPing)
					r.Get("/shifts", s.listShifts)
					r.Get("/schedule", s.listSchedule)
					r.Get("/shift-notes", s.listShiftNotes)
					r.Post("/shift-notes", s.addShiftNote)

					// Manager+.
					r.Group(func(r chi.Router) {
						r.Use(requireRole("management"))
						r.Put("/creators/{id}/assignments", s.setAssignments)
						r.Put("/creators/{id}/persona", s.putPersona)
						r.Get("/vault/fanvue", s.listFanvueLibrary)
						r.Get("/vault/fanvue/folders", s.listFanvueFolders)
						r.Patch("/vault/fanvue/{mediaId}", s.updateFanvueMedia)
						r.Delete("/vault/fanvue/{mediaId}", s.deleteFanvueMedia)
						r.Patch("/vault/{id}", s.updateVault)
						r.Delete("/vault/{id}", s.deleteVault)
						r.Post("/scripts", s.createScript)
						r.Delete("/scripts/{id}", s.deleteScript)
						r.Get("/creators/stats", s.creatorStats)
						r.Get("/campaigns", s.listCampaigns)
						r.Get("/analytics", s.analytics)
						r.Get("/messages-dashboard", s.messagesDashboard)
						r.Get("/messages-dashboard/qc", s.messagesQC)
						r.Get("/spender-report", s.spenderReport)
						r.Get("/earnings-summary", s.earningsSummary)
						r.Get("/tracking-links", s.trackingLinks)
						r.Post("/creators/{id}/split", s.splitInbox)
						r.Post("/schedule", s.addScheduleSlot)
						r.Delete("/schedule/{id}", s.deleteScheduleSlot)
					})

					// Admin+.
					r.Group(func(r chi.Router) {
						r.Use(requireRole("admin"))
						// Mass messages (Ryan, pilot): only QC schedules, sends and unsends. Later, selected chatters may get this too.
						r.Post("/campaigns", s.createCampaign)
						r.Post("/campaigns/{id}/send", s.sendCampaign)
						r.Post("/campaigns/{id}/unsend", s.unsendCampaign)
						r.Delete("/campaigns/{id}", s.deleteCampaign)
						r.Patch("/", s.updateWorkspace)
						r.Put("/settings", s.putSettings)
						r.Patch("/members/{userId}", s.updateMember)
						r.With(rateLimit(30, 10)).Post("/members/{userId}/impersonate", s.impersonate)
						r.Post("/invites", s.createInvite)
						r.Post("/invites/{id}/resend", s.resendInvite)
						r.Delete("/invites/{id}", s.revokeInvite)
						r.Get("/connections", s.listConnections)
						r.Get("/connections/fanvue/start", s.fanvueStart)
						r.Post("/connections/chatbot", s.linkChatbot)
						r.Get("/connections/chatbot/start", s.chatbotStart)
						r.Post("/connections/webhook", s.addWebhookBot)
						r.Post("/connections/{id}/sync", s.syncNow)
						r.Delete("/connections/{id}", s.deleteConnection)
						r.Get("/billing", s.billing)
						r.Get("/tip-overrides", s.listTipOverrides)
						r.Get("/tip-overrides/tip/{invoiceId}", s.tipOverrideDetails)
						r.Post("/tip-overrides", s.createTipOverride)
						r.Post("/tip-overrides/{id}/void", s.voidTipOverride)
						r.Get("/billing/packs", s.billingPacks)
						r.Post("/billing/checkout", s.billingCheckout)
					})

					// Owner.
					r.Group(func(r chi.Router) {
						r.Use(requireRole("owner"))
						r.Post("/transfer", s.transferOwnership)
						r.Delete("/", s.deleteWorkspace)
					})
				})
			})
		})
	})
	return r
}

func (s *Server) initCaches() {
	s.sessions = newCache[User](time.Minute)
	s.members = newCache[Member](time.Minute)
	s.settingsC = newCache[WsSettings](time.Minute)
	s.mediaC = newCache[[]MediaItem](2 * time.Minute)
}
