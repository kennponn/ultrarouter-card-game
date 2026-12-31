package model

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/QuantumNous/new-api/common"
)

const (
	gachaBattleMaxFrameBytes      = 32 << 20
	gachaBattleDefaultMaxRuns     = 500
	gachaBattleDefaultMaxRSSMB    = 256
	gachaBattleDefaultTimeoutMs   = 25000
	gachaBattleWorkerInitTimeout  = 15 * time.Second
	gachaBattleWorkerCloseTimeout = 2 * time.Second
)

const battleNodePoolWorkerScript = `
'use strict';
` + battleSnapshotEncoder + `
const vm = require('node:vm');

const ADAPTERS = new Map([
  ['native', 'FrostNativeBattle'],
  ['migration', 'FrostMigrationServer'],
  ['tower', 'FrostTowerServer'],
]);
const MAX_FRAME = 32 * 1024 * 1024;

function writeFrame(obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32BE(payload.length, 0);
  process.stdout.write(header);
  process.stdout.write(payload);
}

function deepFreeze(obj, seen) {
  if (!obj || typeof obj !== 'object') return obj;
  if (seen.has(obj)) return obj;
  seen.add(obj);
  if (!Object.isFrozen(obj)) {
    try { Object.freeze(obj); } catch (_) {}
  }
  const keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i++) {
    deepFreeze(obj[keys[i]], seen);
  }
  return obj;
}

let sandboxContext = null;
let dispatchScript = null;
let runs = 0;

function initSandbox(scripts) {
  if (!Array.isArray(scripts) || scripts.length < 28) {
    throw new Error('Invalid battle script bundle');
  }
  const host = {
    console: { log() {}, warn() {}, error() {} },
    addEventListener() {},
  };
  host.window = host;
  host.globalThis = host;
  const context = vm.createContext(host);
  for (let i = 0; i < scripts.length; i++) {
    const compiled = new vm.Script(scripts[i], { filename: 'gacha-battle-' + i + '.js' });
    compiled.runInContext(context, { timeout: 5000 });
  }
  const frozenSeen = new WeakSet();
  deepFreeze(context.STARFROST_CARD_CATALOG, frozenSeen);
  deepFreeze(context.FrostMonsterCatalog, frozenSeen);
  deepFreeze(context.FrostEquipmentCatalog, frozenSeen);
  new vm.Script(
    'globalThis.__gachaDispatch = function(adapterName, req) { return globalThis[adapterName].simulate(req); };',
    { filename: 'gacha-dispatch-init.js' }
  ).runInContext(context, { timeout: 2000 });
  sandboxContext = context;
  dispatchScript = new vm.Script('globalThis.__gachaDispatch(__gachaAdapter, __gachaRequest)', {
    filename: 'gacha-dispatch.js',
  });
  writeFrame({
    type: 'ready',
    pid: process.pid,
    rssBytes: process.memoryUsage().rss,
  });
}

function handleRequest(frame) {
  const id = frame.id;
  const adapter = ADAPTERS.get(frame.mode);
  if (!adapter) {
    writeFrame({ id, ok: false, error: 'Invalid battle mode', rssBytes: process.memoryUsage().rss, runs });
    return;
  }
  if (!sandboxContext || !dispatchScript) {
    writeFrame({ id, ok: false, error: 'Worker not initialized', rssBytes: process.memoryUsage().rss, runs });
    return;
  }
  const timeout = Number.isInteger(frame.timeoutMs) && frame.timeoutMs > 0 ? frame.timeoutMs : 20000;
  try {
    sandboxContext.__gachaAdapter = adapter;
    sandboxContext.__gachaRequest = frame.request;
    const result = dispatchScript.runInContext(sandboxContext, { timeout });
    sandboxContext.__gachaRequest = null;
    packBattleSnapshots(result);
    runs++;
    writeFrame({
      id,
      ok: true,
      result,
      rssBytes: process.memoryUsage().rss,
      runs,
    });
  } catch (err) {
    sandboxContext.__gachaRequest = null;
    runs++;
    writeFrame({
      id,
      ok: false,
      error: String(err?.message || '').slice(0, 160),
      rssBytes: process.memoryUsage().rss,
      runs,
    });
  }
}

let pending = Buffer.alloc(0);
let processing = false;
const queue = [];

function drainQueue() {
  if (processing) return;
  processing = true;
  try {
    while (queue.length > 0) {
      const raw = queue.shift();
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch (err) {
        process.stderr.write('gacha worker invalid json: ' + String(err) + '\n');
        process.exit(1);
      }
      if (msg && msg.type === 'init') {
        initSandbox(msg.scripts);
      } else if (msg && msg.type === 'run') {
        handleRequest(msg);
      } else if (msg && msg.type === 'shutdown') {
        process.exit(0);
      } else {
        writeFrame({ id: msg && msg.id, ok: false, error: 'Unknown frame type', rssBytes: process.memoryUsage().rss, runs });
      }
    }
  } finally {
    processing = false;
  }
}

process.stdin.on('data', chunk => {
  pending = pending.length === 0 ? chunk : Buffer.concat([pending, chunk]);
  while (pending.length >= 4) {
    const frameLen = pending.readUInt32BE(0);
    if (frameLen === 0 || frameLen > MAX_FRAME) {
      process.stderr.write('gacha worker invalid frame length: ' + frameLen + '\n');
      process.exit(1);
    }
    if (pending.length < 4 + frameLen) break;
    const body = pending.subarray(4, 4 + frameLen);
    pending = pending.subarray(4 + frameLen);
    queue.push(body);
  }
  drainQueue();
});

process.stdin.on('end', () => {
  process.exit(0);
});
`

type gachaBattlePoolConfig struct {
	Mode       string
	Workers    int
	MaxRuns    int
	MaxRSSByte int64
	Timeout    time.Duration
}

func gachaBattleWorkerCount() int {
	if raw := strings.TrimSpace(os.Getenv("GACHA_BATTLE_WORKERS")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			return min(n, 16)
		}
	}
	return min(max(runtime.GOMAXPROCS(0), 2), 4)
}

func loadGachaBattlePoolConfig() gachaBattlePoolConfig {
	mode := strings.ToLower(strings.TrimSpace(os.Getenv("GACHA_BATTLE_WORKER_MODE")))
	if mode != "oneshot" {
		mode = "pool"
	}
	maxRuns := gachaBattleDefaultMaxRuns
	if raw := strings.TrimSpace(os.Getenv("GACHA_BATTLE_MAX_RUNS_PER_WORKER")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			maxRuns = n
		}
	}
	maxRSSMB := gachaBattleDefaultMaxRSSMB
	if raw := strings.TrimSpace(os.Getenv("GACHA_BATTLE_MAX_RSS_MB")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			maxRSSMB = n
		}
	}
	timeoutMs := gachaBattleDefaultTimeoutMs
	if raw := strings.TrimSpace(os.Getenv("GACHA_BATTLE_TIMEOUT_MS")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			timeoutMs = n
		}
	}
	return gachaBattlePoolConfig{
		Mode:       mode,
		Workers:    gachaBattleWorkerCount(),
		MaxRuns:    maxRuns,
		MaxRSSByte: int64(maxRSSMB) << 20,
		Timeout:    time.Duration(timeoutMs) * time.Millisecond,
	}
}

func writeGachaFrame(w io.Writer, payload []byte) error {
	if len(payload) == 0 || len(payload) > gachaBattleMaxFrameBytes {
		return errors.New("battle worker frame size out of bounds")
	}
	var header [4]byte
	binary.BigEndian.PutUint32(header[:], uint32(len(payload)))
	if _, err := w.Write(header[:]); err != nil {
		return err
	}
	_, err := w.Write(payload)
	return err
}

func readGachaFrame(r *bufio.Reader) ([]byte, error) {
	var header [4]byte
	if _, err := io.ReadFull(r, header[:]); err != nil {
		return nil, err
	}
	length := binary.BigEndian.Uint32(header[:])
	if length == 0 || length > gachaBattleMaxFrameBytes {
		return nil, errors.New("unreadable or oversized battle worker frame")
	}
	buf := make([]byte, length)
	if _, err := io.ReadFull(r, buf); err != nil {
		return nil, err
	}
	return buf, nil
}

type gachaBattleWorker struct {
	cmd       *exec.Cmd
	stdin     io.WriteCloser
	stdout    *bufio.Reader
	pid       int
	runs      int
	rssBytes  int64
	closeOnce sync.Once
	waitDone  chan struct{}
}

type gachaBattleWorkerReady struct {
	Type     string `json:"type"`
	PID      int    `json:"pid"`
	RSSBytes int64  `json:"rssBytes"`
}

type gachaBattleWorkerResponse struct {
	ID       uint64          `json:"id"`
	OK       *bool           `json:"ok"`
	Result   json.RawMessage `json:"result"`
	Error    string          `json:"error"`
	RSSBytes int64           `json:"rssBytes"`
	Runs     int             `json:"runs"`
}

func spawnGachaBattleWorker(nodeBin string, workerScript string, initScriptsJSON []byte, initTimeout time.Duration) (*gachaBattleWorker, error) {
	cmd := exec.Command(nodeBin, "--v8-pool-size=1", "--max-old-space-size=256", "-e", workerScript)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		return nil, err
	}
	cmd.Stderr = io.Discard
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrGachaBattleUnavailable, err)
	}
	worker := &gachaBattleWorker{
		cmd:      cmd,
		stdin:    stdin,
		stdout:   bufio.NewReaderSize(stdoutPipe, 64*1024),
		pid:      cmd.Process.Pid,
		waitDone: make(chan struct{}),
	}
	go func() {
		_ = cmd.Wait()
		close(worker.waitDone)
	}()

	var initBuf bytes.Buffer
	initBuf.Grow(len(initScriptsJSON) + 32)
	initBuf.WriteString(`{"type":"init","scripts":`)
	initBuf.Write(initScriptsJSON)
	initBuf.WriteByte('}')

	readyCh := make(chan error, 1)
	go func() {
		if err := writeGachaFrame(worker.stdin, initBuf.Bytes()); err != nil {
			readyCh <- err
			return
		}
		raw, err := readGachaFrame(worker.stdout)
		if err != nil {
			readyCh <- err
			return
		}
		var ready gachaBattleWorkerReady
		if err := common.Unmarshal(raw, &ready); err != nil || ready.Type != "ready" {
			readyCh <- errors.New("battle worker failed readiness handshake")
			return
		}
		worker.rssBytes = ready.RSSBytes
		readyCh <- nil
	}()

	timer := time.NewTimer(initTimeout)
	defer timer.Stop()
	select {
	case err := <-readyCh:
		if err != nil {
			worker.kill()
			return nil, fmt.Errorf("%w: %v", ErrGachaBattleUnavailable, err)
		}
		return worker, nil
	case <-timer.C:
		worker.kill()
		return nil, fmt.Errorf("%w: worker initialization timeout", ErrGachaBattleUnavailable)
	}
}

func (w *gachaBattleWorker) kill() {
	if w == nil {
		return
	}
	w.closeOnce.Do(func() {
		_ = w.stdin.Close()
		if w.cmd != nil && w.cmd.Process != nil {
			_ = w.cmd.Process.Kill()
		}
		<-w.waitDone
	})
}

func (w *gachaBattleWorker) closeGraceful() {
	if w == nil {
		return
	}
	w.closeOnce.Do(func() {
		_ = w.stdin.Close()
		timer := time.NewTimer(gachaBattleWorkerCloseTimeout)
		defer timer.Stop()
		select {
		case <-w.waitDone:
		case <-timer.C:
			if w.cmd != nil && w.cmd.Process != nil {
				_ = w.cmd.Process.Kill()
			}
			<-w.waitDone
		}
	})
}

func (w *gachaBattleWorker) execute(id uint64, mode string, requestJSON []byte, timeout time.Duration) (gachaBattleWorkerResponse, error) {
	var frameBuf bytes.Buffer
	frameBuf.Grow(len(requestJSON) + 96)
	vmTimeoutMs := int64(timeout / time.Millisecond)
	if vmTimeoutMs <= 0 {
		vmTimeoutMs = gachaBattleDefaultTimeoutMs
	}
	fmt.Fprintf(&frameBuf, `{"type":"run","id":%d,"mode":%q,"timeoutMs":%d,"request":`, id, mode, vmTimeoutMs)
	frameBuf.Write(requestJSON)
	frameBuf.WriteByte('}')

	type execResult struct {
		resp gachaBattleWorkerResponse
		err  error
	}
	done := make(chan execResult, 1)
	go func() {
		if err := writeGachaFrame(w.stdin, frameBuf.Bytes()); err != nil {
			done <- execResult{err: err}
			return
		}
		raw, err := readGachaFrame(w.stdout)
		if err != nil {
			done <- execResult{err: err}
			return
		}
		var resp gachaBattleWorkerResponse
		if err := common.Unmarshal(raw, &resp); err != nil {
			done <- execResult{err: err}
			return
		}
		if resp.ID != id || resp.OK == nil || (*resp.OK && resp.Error != "") || (!*resp.OK && len(resp.Result) != 0) {
			done <- execResult{err: errors.New("invalid battle worker response envelope")}
			return
		}
		done <- execResult{resp: resp}
	}()

	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case res := <-done:
		if res.err != nil {
			return gachaBattleWorkerResponse{}, res.err
		}
		w.runs = res.resp.Runs
		w.rssBytes = res.resp.RSSBytes
		return res.resp, nil
	case <-timer.C:
		w.kill()
		<-done
		return gachaBattleWorkerResponse{}, context.DeadlineExceeded
	}
}

type gachaBattleWorkerPool struct {
	mu            sync.Mutex
	idle          chan *gachaBattleWorker
	tokens        chan struct{}
	size          int
	nodePath      string
	envPath       string
	workerScript  string
	scriptsJSON   []byte
	closed        bool
	nextReqID     atomic.Uint64
	spawnedCount  atomic.Int64
	rotatedCount  atomic.Int64
	killedCount   atomic.Int64
	activeWorkers sync.WaitGroup
}

func newGachaBattleWorkerPool(size int, workerScript string, scriptsJSON []byte) *gachaBattleWorkerPool {
	if size < 1 {
		size = 1
	}
	tokens := make(chan struct{}, size)
	for range size {
		tokens <- struct{}{}
	}
	return &gachaBattleWorkerPool{
		idle:         make(chan *gachaBattleWorker, size),
		tokens:       tokens,
		size:         size,
		workerScript: workerScript,
		scriptsJSON:  scriptsJSON,
	}
}

func (p *gachaBattleWorkerPool) resolveNodePath() (string, error) {
	currentEnvPath := os.Getenv("PATH")
	p.mu.Lock()
	if p.nodePath != "" && p.envPath == currentEnvPath {
		resolved := p.nodePath
		p.mu.Unlock()
		return resolved, nil
	}
	p.mu.Unlock()

	resolved, err := exec.LookPath("node")
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrGachaBattleUnavailable, err)
	}
	p.mu.Lock()
	p.nodePath = resolved
	p.envPath = currentEnvPath
	p.mu.Unlock()
	return resolved, nil
}

func (p *gachaBattleWorkerPool) acquire(waitLimit time.Duration) (*gachaBattleWorker, error) {
	nodePath, err := p.resolveNodePath()
	if err != nil {
		return nil, err
	}
	select {
	case worker := <-p.idle:
		if worker != nil {
			return worker, nil
		}
	default:
	}
	select {
	case worker := <-p.idle:
		if worker != nil {
			return worker, nil
		}
	case <-p.tokens:
		worker, err := spawnGachaBattleWorker(nodePath, p.workerScript, p.scriptsJSON, gachaBattleWorkerInitTimeout)
		if err != nil {
			p.tokens <- struct{}{}
			return nil, err
		}
		p.spawnedCount.Add(1)
		return worker, nil
	default:
		timer := time.NewTimer(waitLimit)
		defer timer.Stop()
		select {
		case worker := <-p.idle:
			if worker != nil {
				return worker, nil
			}
			return nil, ErrGachaBattleUnavailable
		case <-p.tokens:
			worker, err := spawnGachaBattleWorker(nodePath, p.workerScript, p.scriptsJSON, gachaBattleWorkerInitTimeout)
			if err != nil {
				p.tokens <- struct{}{}
				return nil, err
			}
			p.spawnedCount.Add(1)
			return worker, nil
		case <-timer.C:
			return nil, ErrGachaBattleBusy
		}
	}
	return nil, ErrGachaBattleUnavailable
}

func (p *gachaBattleWorkerPool) releaseOrRecycle(worker *gachaBattleWorker, healthy bool, cfg gachaBattlePoolConfig) {
	if worker == nil {
		return
	}
	p.mu.Lock()
	closed := p.closed
	p.mu.Unlock()
	if closed {
		go worker.closeGraceful()
		return
	}
	if !healthy {
		p.killedCount.Add(1)
		worker.kill()
		p.tokens <- struct{}{}
		p.warmReplacementAsync()
		return
	}
	if worker.runs >= cfg.MaxRuns || worker.rssBytes >= cfg.MaxRSSByte {
		p.rotatedCount.Add(1)
		p.tokens <- struct{}{}
		go worker.closeGraceful()
		p.warmReplacementAsync()
		return
	}
	select {
	case p.idle <- worker:
	default:
		p.tokens <- struct{}{}
		go worker.closeGraceful()
	}
}

func (p *gachaBattleWorkerPool) warmReplacementAsync() {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	select {
	case <-p.tokens:
		p.activeWorkers.Add(1)
	default:
		p.mu.Unlock()
		return
	}
	p.mu.Unlock()
	go func() {
		defer p.activeWorkers.Done()
		p.mu.Lock()
		closed := p.closed
		p.mu.Unlock()
		if closed {
			p.tokens <- struct{}{}
			return
		}
		nodePath, err := p.resolveNodePath()
		if err != nil {
			p.tokens <- struct{}{}
			return
		}
		worker, err := spawnGachaBattleWorker(nodePath, p.workerScript, p.scriptsJSON, gachaBattleWorkerInitTimeout)
		if err != nil {
			p.tokens <- struct{}{}
			return
		}
		p.spawnedCount.Add(1)
		p.mu.Lock()
		closed = p.closed
		p.mu.Unlock()
		if closed {
			worker.closeGraceful()
			p.tokens <- struct{}{}
			return
		}
		select {
		case p.idle <- worker:
		default:
			worker.closeGraceful()
			p.tokens <- struct{}{}
		}
	}()
}

func (p *gachaBattleWorkerPool) run(mode string, requestJSON []byte, timeout time.Duration, cfg gachaBattlePoolConfig, validate func([]byte) bool) ([]byte, error) {
	if timeout <= 0 {
		timeout = cfg.Timeout
	}
	worker, err := p.acquire(time.Second)
	if err != nil {
		if errors.Is(err, ErrGachaBattleBusy) {
			return nil, err
		}
		return nil, fmt.Errorf("%w: mode=%s reason=worker_start", ErrGachaBattleUnavailable, mode)
	}
	// A dead pipe (including a worker that exited while idle) must not cost a
	// player a battle. Retry only the pure simulation, on a clean VM, with
	// the same serialized input/seed, capacity token and remaining deadline.
	deadline := time.Now().Add(timeout)
	for attempt := 0; ; attempt++ {
		remaining := time.Until(deadline)
		if remaining <= 0 {
			p.releaseOrRecycle(worker, true, cfg)
			return nil, fmt.Errorf("%w: mode=%s reason=vm_timeout", ErrGachaBattleUnavailable, mode)
		}
		resp, execErr := worker.execute(p.nextReqID.Add(1), mode, requestJSON, remaining)
		if execErr == nil {
			if !*resp.OK {
				failure := battleScriptFailure(mode, resp.Error)
				p.releaseOrRecycle(worker, errors.Is(failure, ErrGachaBattleInput), cfg)
				return nil, failure
			}
			// Validate before releasing the worker. A malformed battle result
			// must never be settled or leave a broken VM in circulation.
			if len(resp.Result) == 0 || bytes.Equal(resp.Result, []byte("null")) || !validate(resp.Result) {
				p.releaseOrRecycle(worker, false, cfg)
				return nil, invalidBattleReport(mode)
			}
			p.releaseOrRecycle(worker, true, cfg)
			return resp.Result, nil
		}
		if errors.Is(execErr, context.DeadlineExceeded) {
			p.releaseOrRecycle(worker, false, cfg)
			return nil, fmt.Errorf("%w: mode=%s reason=vm_timeout", ErrGachaBattleUnavailable, mode)
		}
		if attempt > 0 || time.Until(deadline) <= 0 {
			p.releaseOrRecycle(worker, false, cfg)
			return nil, fmt.Errorf("%w: mode=%s reason=worker_transport", ErrGachaBattleUnavailable, mode)
		}
		p.killedCount.Add(1)
		worker.kill()
		worker, err = spawnGachaBattleWorker(worker.cmd.Path, p.workerScript, p.scriptsJSON, min(time.Until(deadline), gachaBattleWorkerInitTimeout))
		if err != nil {
			p.tokens <- struct{}{}
			return nil, fmt.Errorf("%w: mode=%s reason=worker_restart", ErrGachaBattleUnavailable, mode)
		}
		p.spawnedCount.Add(1)
	}
}

func (p *gachaBattleWorkerPool) shutdown() {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return
	}
	p.closed = true
	p.mu.Unlock()

	for {
		select {
		case worker := <-p.idle:
			if worker != nil {
				worker.closeGraceful()
			}
		default:
			p.activeWorkers.Wait()
			for {
				select {
				case worker := <-p.idle:
					if worker != nil {
						worker.closeGraceful()
					}
				default:
					return
				}
			}
		}
	}
}

var (
	gachaBattlePoolMu      sync.Mutex
	gachaBattleDefaultPool *gachaBattleWorkerPool
	gachaBattlePoolEnvSize int
)

func getGachaBattlePool(cfg gachaBattlePoolConfig) *gachaBattleWorkerPool {
	gachaBattlePoolMu.Lock()
	defer gachaBattlePoolMu.Unlock()
	if gachaBattleDefaultPool != nil && gachaBattlePoolEnvSize == cfg.Workers {
		return gachaBattleDefaultPool
	}
	if gachaBattleDefaultPool != nil {
		old := gachaBattleDefaultPool
		go old.shutdown()
	}
	gachaBattleDefaultPool = newGachaBattleWorkerPool(cfg.Workers, battleNodePoolWorkerScript, gachaBattleScripts)
	gachaBattlePoolEnvSize = cfg.Workers
	return gachaBattleDefaultPool
}

func ShutdownGachaBattlePool() {
	gachaBattlePoolMu.Lock()
	pool := gachaBattleDefaultPool
	gachaBattleDefaultPool = nil
	gachaBattlePoolEnvSize = 0
	gachaBattlePoolMu.Unlock()
	if pool != nil {
		pool.shutdown()
	}
}
