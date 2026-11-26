package main

import (
	"sync"
	"time"
)

// ttlCache is a tiny in-memory cache. The DB is remote (~200ms per query), so the
// session and membership checks that run on every request are cached briefly and
// dropped immediately on logout / role change / removal.
type ttlCache[V any] struct {
	mu  sync.Mutex
	ttl time.Duration
	m   map[string]cacheItem[V]
}

type cacheItem[V any] struct {
	v   V
	exp time.Time
}

func newCache[V any](ttl time.Duration) *ttlCache[V] {
	return &ttlCache[V]{ttl: ttl, m: map[string]cacheItem[V]{}}
}

func (c *ttlCache[V]) get(k string) (V, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	it, ok := c.m[k]
	if !ok || time.Now().After(it.exp) {
		delete(c.m, k)
		var zero V
		return zero, false
	}
	return it.v, true
}

func (c *ttlCache[V]) set(k string, v V) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.m) > 10000 {
		c.m = map[string]cacheItem[V]{}
	}
	c.m[k] = cacheItem[V]{v, time.Now().Add(c.ttl)}
}

// clear drops everything (used on any membership change; simple and safe).
func (c *ttlCache[V]) clear() {
	c.mu.Lock()
	c.m = map[string]cacheItem[V]{}
	c.mu.Unlock()
}

func (c *ttlCache[V]) del(k string) {
	c.mu.Lock()
	delete(c.m, k)
	c.mu.Unlock()
}
