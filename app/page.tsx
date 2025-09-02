"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { TrendingUp, ShieldAlert, Calculator, RefreshCw, AlertCircle, Zap } from "lucide-react";
import { motion } from "framer-motion";

/**
 * Gold Micro-Account Risk Dashboard (Live)
 * - Adds Twelve Data live price integration (user supplies API key)
 * - Auto-refreshes every 5 seconds
 * - Includes: Trend Strength (short vs long EMA) and Spike Alerts (>= $2 move over 1 minute)
 * - Built to be safe for very small accounts (e.g., $20) trading XAU/USD
 *
 * IMPORTANT: paste your Twelve Data API key into the API Key field and click "Start Live".
 * Twelve Data endpoint used: https://api.twelvedata.com/price?symbol=XAU/USD&apikey=YOUR_API_KEY
 */

export default function GoldRiskDashboardLive() {
  // ===== Inputs =====
  const [balance, setBalance] = useState<number>(20);
  const [leverage, setLeverage] = useState<number>(200);
  const [entryPrice, setEntryPrice] = useState<number>(3547.0);
  const [riskPct, setRiskPct] = useState<number>(2);
  const [stopDistance, setStopDistance] = useState<number>(5);
  const [tpDistance, setTpDistance] = useState<number>(10);
  const [fees, setFees] = useState<number>(0.16);
  const [spreadBuffer, setSpreadBuffer] = useState<number>(0.5);
  const [holdOvernight, setHoldOvernight] = useState<boolean>(false);
  const [swapPerDay, setSwapPerDay] = useState<number>(-0.48);
  const [direction, setDirection] = useState<"long" | "short">("long");

  // Live price / API
  const [apiKey, setApiKey] = useState<string>("");
  const [liveEnabled, setLiveEnabled] = useState<boolean>(false);
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>("idle");
  const priceHistoryRef = useRef<number[]>([]); // keeps last N prices
  const spikeAlertRef = useRef<boolean>(false);

  // Timing
  const REFRESH_MS = 5000; // 5 seconds
  const PRICE_HISTORY_MAX = 60 / (REFRESH_MS / 1000) + 5; // ~1 minute worth + cushion

  // ===== Derived calculations =====
  useEffect(() => {
    if (livePrice !== null) setEntryPrice(livePrice);
  }, [livePrice]);

  const riskAmount = useMemo(() => (balance * riskPct) / 100, [balance, riskPct]);
  const posFromRisk = useMemo(() => {
    if (stopDistance <= 0) return 0;
    return +(riskAmount / stopDistance).toFixed(4);
  }, [riskAmount, stopDistance]);
  const marginRequirement = useMemo(() => {
    return +((entryPrice * posFromRisk) / leverage).toFixed(2);
  }, [entryPrice, posFromRisk, leverage]);
  const upfrontCosts = useMemo(() => +(fees + spreadBuffer).toFixed(2), [fees, spreadBuffer]);
  const overnightCost = useMemo(() => (holdOvernight ? swapPerDay : 0), [holdOvernight, swapPerDay]);
  const freeAfterOpen = useMemo(() => +(balance - marginRequirement - Math.max(0, upfrontCosts)).toFixed(2), [balance, marginRequirement, upfrontCosts]);
  const marginOk = freeAfterOpen >= 0.5;
  const rewardAmount = useMemo(() => +(posFromRisk * tpDistance).toFixed(2), [posFromRisk, tpDistance]);
  const rr = useMemo(() => (riskAmount > 0 ? +(rewardAmount / riskAmount).toFixed(2) : 0), [rewardAmount, riskAmount]);
  const pipValue = useMemo(() => +posFromRisk.toFixed(4), [posFromRisk]);
  const posFromMargin = useMemo(() => {
    if (entryPrice <= 0 || leverage <= 0) return 0;
    const maxOz = ((balance - Math.max(0, upfrontCosts)) * leverage) / entryPrice;
    return +Math.max(0, maxOz).toFixed(4);
  }, [balance, leverage, entryPrice, upfrontCosts]);
  const cappedPos = useMemo(() => +(Math.min(posFromRisk, posFromMargin)).toFixed(4), [posFromRisk, posFromMargin]);
  const cappedMarginRequirement = useMemo(() => +((entryPrice * cappedPos) / leverage).toFixed(2), [entryPrice, cappedPos, leverage]);
  const cappedReward = useMemo(() => +(cappedPos * tpDistance).toFixed(2), [cappedPos, tpDistance]);
  const cappedRisk = useMemo(() => +(cappedPos * stopDistance).toFixed(2), [cappedPos, stopDistance]);
  const cappedRR = useMemo(() => (cappedRisk > 0 ? +(cappedReward / cappedRisk).toFixed(2) : 0), [cappedReward, cappedRisk]);

  // ===== EMA Trend Strength =====
  function calcEMA(prices: number[], period: number) {
    if (!prices.length || prices.length < period) return null;
    const k = 2 / (period + 1);
    let ema = prices[0];
    for (let i = 1; i < prices.length; i++) {
      ema = prices[i] * k + ema * (1 - k);
    }
    return ema;
  }

  const trendStrength = useMemo(() => {
    const prices = priceHistoryRef.current;
    if (prices.length < 5) return { label: "Neutral", score: 0 };
    const short = calcEMA(prices.slice(-20), 8);
    const long = calcEMA(prices.slice(-50), 21);
    if (short === null || long === null) return { label: "Neutral", score: 0 };
    const diff = short - long;
    const score = +(diff / long).toFixed(4);
    if (score > 0.001) return { label: "Bullish", score };
    if (score < -0.001) return { label: "Bearish", score };
    return { label: "Neutral", score };
  }, [livePrice]);

  // ===== Spike detection (>= $2 move over ~1 minute) =====
  useEffect(() => {
    const prices = priceHistoryRef.current;
    if (prices.length < 2) return;
    const now = prices[prices.length - 1];
    // find price ~1 minute ago (approx PRICE_HISTORY_MAX index)
    const lookbackIndex = Math.max(0, prices.length - Math.round(60 / (REFRESH_MS / 1000)));
    const then = prices[lookbackIndex] || prices[0];
    const diff = Math.abs(now - then);
    const triggered = diff >= 2; // $2 spike
    spikeAlertRef.current = triggered;
  }, [livePrice]);

  // ===== Live fetch logic =====
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    async function fetchPrice() {
      if (!apiKey) {
        setStatusMsg("No API key");
        return;
      }
      try {
        const res = await fetch(`https://api.twelvedata.com/price?symbol=XAU/USD&apikey=${apiKey}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data && data.price) {
          const p = Number(data.price);
          if (!Number.isFinite(p)) throw new Error("Invalid price");
          setLivePrice(p);
          pushPrice(p);
          setStatusMsg("live");
        } else if (data && data.message) {
          setStatusMsg(`error: ${data.message}`);
        } else {
          setStatusMsg("unexpected response");
        }
      } catch (err: any) {
        setStatusMsg(`err: ${err.message || String(err)}`);
      }
    }

    function start() {
      fetchPrice();
      timer = setInterval(fetchPrice, REFRESH_MS);
    }
    if (liveEnabled) start();
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [liveEnabled, apiKey]);

  function pushPrice(p: number) {
    const arr = priceHistoryRef.current;
    arr.push(p);
    if (arr.length > PRICE_HISTORY_MAX) arr.shift();
    // maintain ref
    priceHistoryRef.current = arr;
  }

  // helper to start/stop live safely
  function toggleLive() {
    if (!liveEnabled) {
      if (!apiKey) {
        setStatusMsg("Please paste API key first");
        return;
      }
      setLiveEnabled(true);
      setStatusMsg("starting...");
    } else {
      setLiveEnabled(false);
      setStatusMsg("stopped");
    }
  }

  // ===== Presets =====
  const applyPreset = (type: "trend" | "scalp" | "breakout") => {
    if (type === "trend") {
      setStopDistance(5);
      setTpDistance(10);
      setRiskPct(2);
      setDirection("long");
    } else if (type === "scalp") {
      setStopDistance(3);
      setTpDistance(4.5);
      setRiskPct(1);
    } else {
      setStopDistance(7);
      setTpDistance(14);
      setRiskPct(1.5);
    }
  };

  return (
    <div className="min-h-screen w-full bg-neutral-50 text-neutral-900 p-4 md:p-8">
      <motion.h1 initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="text-2xl md:text-3xl font-semibold mb-4">
        Gold Micro-Account Dashboard — Live
      </motion.h1>

      <p className="text-sm md:text-base text-neutral-600 mb-6 max-w-3xl">
        Connect your Twelve Data API key, then click <span className="font-medium">Start Live</span>. The dashboard auto-refreshes every 5s, computes sizes, and shows trend & spike alerts for scalping.
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Inputs */}
        <Card className="rounded-2xl shadow-sm">
          <CardContent className="p-4 md:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Calculator className="h-5 w-5" />
              <h2 className="text-lg font-semibold">Inputs & Live</h2>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Account Balance (USD)</Label>
                <Input inputMode="decimal" value={balance} onChange={(e) => setBalance(Number(e.target.value) || 0)} />
              </div>
              <div>
                <Label>Leverage</Label>
                <Input inputMode="numeric" value={leverage} onChange={(e) => setLeverage(Number(e.target.value) || 0)} />
              </div>

              <div className="col-span-2">
                <Label>Twelve Data API Key</Label>
                <div className="flex gap-2">
                  <Input inputMode="text" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="Paste your API key here" />
                  <Button variant="secondary" onClick={toggleLive}>{liveEnabled ? "Stop Live" : "Start Live"}</Button>
                </div>
                <p className="text-xs text-neutral-500 mt-1">Free keys allow many requests — keep below provider limits. If you see errors, stop and wait 1 minute.</p>
              </div>

              <div>
                <Label>Current/Entry Price (XAUUSD)</Label>
                <Input inputMode="decimal" value={livePrice ?? entryPrice} onChange={(e) => setEntryPrice(Number(e.target.value) || 0)} />
              </div>

              <div>
                <Label>Status</Label>
                <div className="p-2 rounded-xl border border-neutral-200 bg-white text-sm">{statusMsg} {livePrice ? `• ${livePrice}` : ''}</div>
              </div>

              <div>
                <Label>Stop Distance ($)</Label>
                <Input inputMode="decimal" value={stopDistance} onChange={(e) => setStopDistance(Number(e.target.value) || 0)} />
              </div>
              <div>
                <Label>Take Profit Dist. ($)</Label>
                <Input inputMode="decimal" value={tpDistance} onChange={(e) => setTpDistance(Number(e.target.value) || 0)} />
              </div>

              <div className="col-span-2">
                <Label>Risk per Trade: {riskPct}%</Label>
                <div className="flex items-center gap-3">
                  <Slider value={[riskPct]} onValueChange={(v) => setRiskPct(v[0])} min={0.25} max={5} step={0.25} className="w-full" />
                  <Button variant="outline" size="sm" onClick={() => setRiskPct(1)}>1%</Button>
                  <Button variant="outline" size="sm" onClick={() => setRiskPct(2)}>2%</Button>
                </div>
              </div>

              <div>
                <Label>Fees/Commissions (USD)</Label>
                <Input inputMode="decimal" value={fees} onChange={(e) => setFees(Number(e.target.value) || 0)} />
              </div>
              <div>
                <Label>Spread/Slippage Buffer (USD)</Label>
                <Input inputMode="decimal" value={spreadBuffer} onChange={(e) => setSpreadBuffer(Number(e.target.value) || 0)} />
              </div>

              <div className="flex items-center gap-3 col-span-2">
                <Switch checked={holdOvernight} onCheckedChange={setHoldOvernight} id="overnight" />
                <Label htmlFor="overnight">Plan to hold overnight?</Label>
                <div className="ml-auto flex items-center gap-2">
                  <Label>Swap per day</Label>
                  <Input className="w-24" inputMode="decimal" value={swapPerDay} onChange={(e) => setSwapPerDay(Number(e.target.value) || 0)} />
                </div>
              </div>

              <div className="col-span-2 flex items-center gap-2">
                <Label>Direction</Label>
                <Button variant={direction === "long" ? "default" : "outline"} onClick={() => setDirection("long")}>Long</Button>
                <Button variant={direction === "short" ? "default" : "outline"} onClick={() => setDirection("short")}>
                  Short
                </Button>
                <div className="ml-auto flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={() => applyPreset("trend")}><TrendingUp className="h-4 w-4 mr-1" />Trend</Button>
                  <Button variant="secondary" size="sm" onClick={() => applyPreset("scalp")}><Zap className="h-4 w-4 mr-1" />Scalp</Button>
                  <Button variant="secondary" size="sm" onClick={() => applyPreset("breakout")}><RefreshCw className="h-4 w-4 mr-1" />Breakout</Button>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Results & Live indicators */}
        <Card className="rounded-2xl shadow-sm lg:col-span-2">
          <CardContent className="p-4 md:p-6 space-y-6">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5" />
              <h2 className="text-lg font-semibold">Position Sizing & Live Indicators</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Stat label="Risk $ per trade" value={`$${riskAmount.toFixed(2)}`} sub={`${riskPct}% of $${balance}`} />
              <Stat label="Position size (oz) — risk model" value={`${posFromRisk} oz`} sub={`$${stopDistance} SL → $${riskAmount.toFixed(2)} risk`} />
              <Stat label="Req. margin — risk model" value={`$${marginRequirement.toFixed(2)}`} sub={`${leverage}× on $${entryPrice}`} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Stat label="Upfront costs est." value={`$${upfrontCosts.toFixed(2)}`} sub="fees + spread buffer" />
              <Stat label="Overnight cost (opt)" value={`${overnightCost >= 0 ? "+" : ""}$${overnightCost.toFixed(2)}/day`} sub={holdOvernight ? "applied if you hold" : "disabled"} />
              <Stat label="$1 move P/L" value={`$${pipValue.toFixed(4)}`} sub="per $1 move in gold" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Stat label="Reward (TP)" value={`$${rewardAmount.toFixed(2)}`} sub={`TP distance $${tpDistance}`} />
              <Stat label="R:R — risk model" value={`${rr} R`} sub="reward / risk" />
              <Stat label="Free cash after open" value={`$${freeAfterOpen.toFixed(2)}`} sub="approx. equity buffer" warn={!marginOk} />
            </div>

            <div className="border-t pt-4">
              <h3 className="font-semibold mb-2">Live Indicators</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-2xl border border-neutral-200 bg-white">
                  <div className="text-xs text-neutral-500">Live Price</div>
                  <div className="text-2xl font-semibold">{livePrice ?? entryPrice}</div>
                  <div className="text-xs text-neutral-500 mt-1">Source: Twelve Data • Refresh: 5s</div>
                </div>

                <div className={`p-4 rounded-2xl border ${trendStrength.label === 'Bullish' ? 'border-green-300 bg-green-50' : trendStrength.label === 'Bearish' ? 'border-red-300 bg-red-50' : 'border-neutral-200 bg-white'}`}>
                  <div className="text-xs text-neutral-500">Trend Strength</div>
                  <div className="text-lg font-semibold">{trendStrength.label}</div>
                  <div className="text-xs text-neutral-500 mt-1">Score: {trendStrength.score}</div>
                </div>

                <div className={`p-4 rounded-2xl border ${spikeAlertRef.current ? 'border-red-300 bg-red-50' : 'border-neutral-200 bg-white'}`}>
                  <div className="text-xs text-neutral-500">Spike Alert (1m)</div>
                  <div className={`text-lg font-semibold ${spikeAlertRef.current ? 'text-red-700' : ''}`}>{spikeAlertRef.current ? 'SPIKE!' : 'No spike'}</div>
                  <div className="text-xs text-neutral-500 mt-1">Triggered on ≥ $2 move in ~1 minute</div>
                </div>
              </div>
            </div>

            <div className="border-t pt-4">
              <h3 className="font-semibold mb-2">Margin Constraint Check</h3>
              <p className="text-sm text-neutral-600 mb-3">If your broker blocks orders due to margin/fees, use the <span className="font-medium">capped</span> (margin-safe) size below.</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Stat label="Position size (oz) — capped" value={`${cappedPos} oz`} sub="min(risk size, margin size)" />
                <Stat label="Req. margin — capped" value={`$${cappedMarginRequirement.toFixed(2)}`} sub={`${leverage}× on $${entryPrice}`} />
                <Stat label="R:R — capped" value={`${cappedRR} R`} sub={`risk $${cappedRisk.toFixed(2)} → reward $${cappedReward.toFixed(2)}`} />
              </div>

              {!marginOk && (
                <AlertBox title="Insufficient free margin" subtitle="Reduce position size, widen leverage (riskier), or deposit a small buffer." />
              )}
            </div>

            <div className="border-t pt-4">
              <h3 className="font-semibold mb-2">Trade Ticket (copy to your platform)</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                <KV k="Direction" v={direction === "long" ? "BUY (long)" : "SELL (short)"} />
                <KV k="Position size" v={`${cappedPos} oz`} />
                <KV k="Entry price" v={`$${entryPrice}`} />
                <KV k="Stop loss" v={`$${(entryPrice + (direction === "long" ? -stopDistance : stopDistance)).toFixed(2)}`} />
                <KV k="Take profit" v={`$${(entryPrice + (direction === "long" ? tpDistance : -tpDistance)).toFixed(2)}`} />
                <KV k="Est. margin required" v={`$${cappedMarginRequirement.toFixed(2)}`} />
              </div>
              <p className="text-xs text-neutral-500 mt-2">Note: This is a planning tool. Your broker's exact margin, fees, swap and contract size rules prevail.</p>
            </div>

            <div className="border-t pt-4">
              <div className="flex items-center gap-2 mb-2">
                <ShieldAlert className="h-4 w-4" />
                <h3 className="font-semibold">Safety Tips</h3>
              </div>
              <ul className="list-disc list-inside text-sm text-neutral-700 space-y-1">
                <li>For balances under $50, keep size ≤ <span className="font-medium">0.01 oz</span> unless your stop is tiny.</li>
                <li>Aim for <span className="font-medium">R:R ≥ 1.5</span>. Skip any trade below that.</li>
                <li>Prefer day trades; disable overnight unless you understand swaps and gaps.</li>
                <li>Re-check size if you change stop distance, fees, or leverage.</li>
              </ul>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={`p-4 rounded-2xl border ${warn ? "border-red-300 bg-red-50" : "border-neutral-200 bg-white"} shadow-sm`}>
      <div className="text-xs text-neutral-500">{label}</div>
      <div className={`text-lg font-semibold ${warn ? "text-red-700" : "text-neutral-900"}`}>{value}</div>
      {sub && <div className="text-xs text-neutral-500 mt-1">{sub}</div>}
    </div>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-center justify-between bg-white rounded-xl border border-neutral-200 px-3 py-2">
      <span className="text-neutral-500">{k}</span>
      <span className="font-medium">{v}</span>
    </div>
  );
}

function AlertBox({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="flex items-start gap-3 p-3 rounded-2xl border border-red-300 bg-red-50">
      <AlertCircle className="h-5 w-5 text-red-600" />
      <div>
        <div className="font-semibold text-red-700">{title}</div>
        {subtitle && <div className="text-sm text-red-700/80">{subtitle}</div>}
      </div>
    </div>
  );
}
