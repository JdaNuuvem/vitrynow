// HTTP local de demonstração. Inicie com "node scripts/qa/reels-demo.mjs".
// O build web desta prévia usa NEXT_PUBLIC_API_URL e API_INTERNAL_URL em http://127.0.0.1:3481.
import { createServer, request as httpRequest } from "node:http";
import { createReadStream, statSync } from "node:fs";
const webOrigin = "http://127.0.0.1:3480";
const media = "/local-ramenku";
const ownerCookie = "vitry_reels_demo_owner=1";
const files = new Map();
function item(id, name, description, priceCents, extra = {}) {
  return {
    id,
    name,
    description,
    priceCents,
    imageUrl: `${media}/${id}.webp`,
    featured: false,
    soldOut: false,
    additionals: [],
    optionGroups: [],
    fromPriceCents: null,
    promoCents: null,
    unavailableByOptions: false,
    ...extra
  };
}
const ramenExtras = [{
  id: "ovo",
  name: "Ovo marinado",
  priceCents: 450
}, {
  id: "chashu",
  name: "Chashu extra",
  priceCents: 750
}];
const categories = [{
  id: "local-ramenku-ramen",
  name: "Ramen",
  icon: null,
  products: [item("tonkotsu", "Tonkotsu ramen", "Caldo de porco, chashu, ovo marinado e nori.", 4290, {
    featured: true,
    additionals: ramenExtras
  }), item("miso", "Miso ramen", "Caldo de missô, macarrão fresco e cebolinha.", 3890, {
    featured: true
  }), item("shoyu", "Shoyu ramen", "Caldo de shoyu, bambu e ovo marinado.", 3990, {
    soldOut: true
  })]
}, {
  id: "acompanhamentos",
  name: "Acompanhamentos",
  icon: null,
  products: [item("gyoza", "Gyoza da casa", "Seis guiozas dourados na chapa, com molho de gengibre.", 2290)]
}, {
  id: "bebidas",
  name: "Bebidas",
  icon: null,
  products: [item("cha-verde", "Chá verde gelado", "Chá verde com gelo, 350 ml.", 990)]
}];
const store = {
  name: "Ramenku",
  slug: "ramenku",
  primaryColor: "#A81E22",
  logoUrl: null,
  coverImageUrl: `${media}/fachada.webp`,
  address: null,
  whatsapp: null,
  openingHours: "Todos os dias",
  minOrderCents: 0,
  accepting: true,
  acceptingOrders: true,
  hours: {
    status: "ABERTO",
    reason: null,
    nextOpenAt: null,
    closesAt: null,
    message: "Aberto"
  },
  prepMinutes: {
    delivery: 45,
    pickup: 25
  },
  deliveryEnabled: true,
  pickupEnabled: true,
  deliveryFeeCents: 600,
  payment: {
    pixAvailable: false
  },
  timezone: "America/Sao_Paulo",
  scheduling: false,
  menuLayout: "REELS",
  hasReels: true
};
const reels = categories[0].products.slice(0, 2).map((product, index) => {
  const id = index === 0 ? "abab3cb9-ac32-4ff6-bd38-d1adf5b1ee5b" : "c5951485-fd7c-40cc-b76b-7e2aaf8b7da1";
  const base = `/media/stores/local-ramenku/reels/${id}`;
  const videoUrl = base + ".mp4",
    posterUrl = base + "-poster.webp";
  const local = new URL(`./reels-demo/media/${product.id}.mp4`, import.meta.url);
  files.set(videoUrl, {
    file: local,
    type: "video/mp4"
  });
  files.set(posterUrl, {
    file: new URL(`./reels-demo/media/${product.id}.webp`, import.meta.url),
    type: "image/webp"
  });
  return {
    id,
    productId: product.id,
    status: "PUBLISHED",
    durationMs: index === 0 ? 6800 : 10000,
    width: 720,
    height: 1280,
    bytes: statSync(local).size,
    errorCode: null,
    errorMessage: null,
    videoUrl,
    posterUrl,
    createdAt: "2026-11-28T12:00:00Z",
    publishedAt: "2026-11-28T12:00:00Z"
  };
});
const publicReels = reels.map(({
  id,
  videoUrl,
  posterUrl,
  durationMs
}, i) => {
  const {
    id: productId,
    name,
    description,
    priceCents,
    promoCents,
    imageUrl,
    soldOut
  } = categories[0].products[i];
  return {
    id,
    videoUrl,
    posterUrl,
    durationMs,
    product: {
      id: productId,
      name,
      description,
      priceCents,
      promoCents,
      imageUrl,
      soldOut
    }
  };
});
const publicRoutes = new Map([["/stores/ramenku/menu", {
  store,
  categories
}], ["/stores/ramenku/reels", {
  reels: publicReels
}], ["/stores/ramenku/delivery-zones", {
  zones: [],
  outsideMode: "DEFAULT_FEE",
  defaultFeeCents: 600,
  freeShippingFromCents: null
}]]);
const adminRoutes = new Map([["/auth/me", {
  user: {
    id: "demo-owner",
    storeId: "local-ramenku",
    email: "demo@example.test",
    role: "OWNER"
  }
}], ["/api/store/settings", {
  store: {
    ...store,
    id: "local-ramenku",
    hideSoldOutProducts: false
  }
}], ["/api/catalog/categories", {
  categories: categories.map(c => ({
    ...c,
    products: c.products.map(p => ({
      ...p,
      active: true
    }))
  }))
}], ["/api/reels", {
  reels
}], ["/api/privacy/status", {
  reauth: "PASSWORD"
}], ["/api/cashier/current", {
  session: null,
  ruleChangeNotice: null,
  toleranceCents: 500,
  staffWithdrawalLimitCents: 0
}], ["/api/store/plan", {
  plan: {
    state: "ACTIVE",
    daysLeft: 30,
    trialEndsAt: "2026-12-28T12:00:00Z"
  }
}], ["/api/notices", {
  notices: []
}]]);
// Dados fictícios para percorrer os botões e campos das telas do painel.
adminRoutes.set("/api/orders", {
  orders: [{
    id: "pedido-contraste",
    code: "0123",
    type: "BALCAO",
    status: "PENDENTE",
    customerName: "Pedido de teste",
    totalCents: 4290,
    items: [{ id: "item", quantity: 1, productName: "Tonkotsu ramen" }],
    payment: null,
    delivererId: null,
    allowedTransitions: [{ to: "EM_PREPARO", label: "Iniciar preparo", kind: "ADVANCE", primary: true }],
  }],
});
adminRoutes.set("/api/orders/awaiting-payment", { count: 0, orders: [] });
adminRoutes.set("/api/orders/history", { rows: [], total: 0, nextCursor: null, period: null, timezone: store.timezone });
adminRoutes.set("/api/deliverers", { deliverers: [] });
adminRoutes.set("/api/cashier/sessions", { sessions: [] });
adminRoutes.set("/api/tables", {
  tables: [{
    id: "mesa", label: "Mesa de teste", position: 1, active: true, free: true,
    pendingOrders: 0, accountOrders: 0, accountCents: 0, qrPath: "/loja/ramenku/m/teste",
  }],
  settings: { qrOrderingEnabled: true, qrOrdersNeedApproval: false },
});
adminRoutes.set("/api/reports/summary", (params) => {
  const today = new Date().toISOString();
  const from = params.get("from") || today;
  const to = params.get("to") || today;
  return {
    from, to, orderCount: 2, revenueCents: 8580, averageTicketCents: 4290, customerCount: 2,
    openCount: 1, openCents: 4290,
    byDay: [{ date: to.slice(0, 10), orderCount: 2, revenueCents: 8580 }],
    byType: { BALCAO: { count: 2, revenueCents: 8580 } },
    topProducts: [{ productName: "Tonkotsu ramen", quantity: 2, revenueCents: 8580 }],
    byDeliverer: [],
  };
});
createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url ?? "/", webOrigin);
  const headers = {
    "Access-Control-Allow-Origin": webOrigin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-order-token",
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8"
  };
  if (request.method === "OPTIONS") {
    response.writeHead(204, headers).end();
    return;
  }
  if (request.method !== "GET") {
    response.writeHead(405, headers).end(JSON.stringify({
      error: "Esta demonstração local é somente para consulta."
    }));
    return;
  }
  if (pathname === "/demo/painel" || pathname === "/demo/dashboard") {
    response.writeHead(303, {
      ...headers,
      Location: webOrigin + (pathname === "/demo/dashboard" ? "/dashboard" : "/dashboard/reels"),
      "Set-Cookie": ownerCookie + "; Path=/; HttpOnly; SameSite=Lax"
    }).end();
    return;
  }
  let data = publicRoutes.get(pathname);
  let status = data ? 200 : 404;
  if (adminRoutes.has(pathname)) {
    const demoOwner = request.headers.cookie?.split(/;\s*/).includes(ownerCookie);
    status = demoOwner ? 200 : 401;
    const entry = adminRoutes.get(pathname);
    data = demoOwner ? (typeof entry === "function" ? entry(searchParams) : entry) : {
      error: "Abra /demo/painel na API de demonstração."
    };
  }
  response.writeHead(status, headers).end(JSON.stringify(data ?? {
    error: "Rota indisponível nesta demonstração."
  }));
}).listen(3481, "127.0.0.1", () => console.log("Catálogo de demonstração em http://127.0.0.1:3481/stores/ramenku/menu"));

// Em produção quem atende /media é o Caddy. Esta entrada mantém o mesmo caminho e a mesma origem do vídeo.
createServer((request, response) => {
  const pathname = new URL(request.url ?? "/", webOrigin).pathname;
  const asset = files.get(pathname);
  if (asset && (request.method === "GET" || request.method === "HEAD")) {
    const {
      size
    } = statSync(asset.file);
    const range = request.headers.range;
    const headers = {
      "Content-Type": asset.type,
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=3600"
    };
    let start = 0,
      end = size - 1;
    if (range) {
      const parsed = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (parsed && (parsed[1] || parsed[2])) {
        start = parsed[1] ? Number(parsed[1]) : Math.max(0, size - Number(parsed[2]));
        end = parsed[1] && parsed[2] ? Math.min(Number(parsed[2]), size - 1) : size - 1;
      }
      if (!parsed || !(parsed[1] || parsed[2]) || !Number.isSafeInteger(start) || start < 0 || start > end) {
        response.writeHead(416, {
          ...headers,
          "Content-Range": `bytes */${size}`
        }).end();
        return;
      }
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    response.writeHead(range ? 206 : 200, {
      ...headers,
      "Content-Length": end - start + 1
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    const stream = createReadStream(asset.file, {
      start,
      end
    });
    response.on("close", () => stream.destroy());
    stream.on("error", () => response.destroy()).pipe(response);
    return;
  }
  const upstream = httpRequest({
    host: "127.0.0.1",
    port: 3482,
    path: request.url,
    method: request.method,
    headers: {
      ...request.headers,
      host: "127.0.0.1:3480"
    }
  }, result => {
    response.writeHead(result.statusCode ?? 502, result.headers);
    result.pipe(response);
  });
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(503, {
      "Content-Type": "text/plain; charset=utf-8"
    });
    response.end("O servidor Next de demonstração ainda está iniciando.");
  });
  request.pipe(upstream);
}).listen(3480, "127.0.0.1", () => console.log("Prévia em " + webOrigin + "/loja/ramenku"));
