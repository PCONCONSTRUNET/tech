'use client'

import { useState, useRef, useEffect } from 'react'
import { Plus, Search, Edit, Trash2, X, Package, Store, Copy, ScanBarcode } from 'lucide-react'
import { createProduct, deleteProduct, toggleVitrineVisibility, updateProduct, lookupBarcode } from '@/actions/product'
import ImageUploader from '@/components/ImageUploader'

export default function ProductClient({ 
  products, 
  categories,
  title = "Produtos",
  type = "PRODUCT"
}: { 
  products?: any[]; 
  categories?: any[];
  title?: string;
  type?: string;
}) {
  const safeProducts = products || [];
  const safeCategories = categories || [];

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<any>(null)
  const [search, setSearch] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const [scanMsg, setScanMsg] = useState('')
  const [scanBusy, setScanBusy] = useState(false)
  const [prefill, setPrefill] = useState<any>(null)
  const videoRef = useRef<HTMLVideoElement>(null)

  async function handleCode(code: string) {
    if (scanBusy) return
    setScanBusy(true)
    setScanMsg('Buscando produto...')
    const r = await lookupBarcode(code)
    setScanBusy(false)
    if (r.error) { setScanMsg(r.error); return }
    if (r.existing) {
      setScanOpen(false)
      const p = safeProducts.find(x => x.id === r.existing!.id)
      if (p) setEditingProduct(p)
      else alert(`Produto já cadastrado: ${r.existing.name}`)
      return
    }
    setPrefill({ barcode: code.replace(/\D/g, ''), ...(r.data || {}), found: !!r.data, source: r.source })
    setScanOpen(false)
    setIsModalOpen(true)
  }

  // Alternativa que funciona em qualquer celular (inclusive iOS): tirar uma foto do código e decodificar.
  async function handlePhoto(file?: File | null) {
    if (!file) return
    setScanBusy(true)
    setScanMsg('Lendo a foto...')
    const url = URL.createObjectURL(file)
    try {
      const { BrowserMultiFormatReader } = await import('@zxing/browser')
      const result = await new BrowserMultiFormatReader().decodeFromImageUrl(url)
      setScanBusy(false)
      await handleCode(result.getText())
    } catch {
      setScanBusy(false)
      setScanMsg('Não consegui ler o código nessa foto. Chegue mais perto, com boa luz e o código reto, e tente de novo, ou digite o número.')
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  useEffect(() => {
    if (!scanOpen) return
    let stream: MediaStream | null = null
    let controls: { stop: () => void } | null = null
    let stop = false
    const Detector = (window as any).BarcodeDetector
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanMsg('Câmera indisponível (precisa de HTTPS). Digite o código ou use um leitor USB.')
      return
    }
    ;(async () => {
      try {
        if (Detector) {
          const detector = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] })
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
          if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play() }
          const tick = async () => {
            if (stop) return
            try {
              const codes = videoRef.current ? await detector.detect(videoRef.current) : []
              if (codes.length) { stop = true; handleCode(codes[0].rawValue); return }
            } catch {}
            setTimeout(tick, 300)
          }
          tick()
        } else {
          // iOS / navegadores sem BarcodeDetector: leitor em JavaScript (ZXing)
          const { BrowserMultiFormatReader } = await import('@zxing/browser')
          const { DecodeHintType, BarcodeFormat } = await import('@zxing/library')
          const hints = new Map<any, any>()
          hints.set(DecodeHintType.POSSIBLE_FORMATS, [
            BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128
          ])
          hints.set(DecodeHintType.TRY_HARDER, true)
          const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 80, delayBetweenScanSuccess: 500 })
          const c = await reader.decodeFromConstraints(
            { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, advanced: [{ focusMode: 'continuous' }] } as any },
            videoRef.current!,
            (result) => {
              if (result && !stop) { stop = true; c.stop(); handleCode(result.getText()) }
            }
          )
          controls = c
          if (stop) c.stop()
        }
      } catch {
        setScanMsg('Não foi possível acessar a câmera. Permita o acesso nas configurações do navegador, ou digite o código.')
      }
    })()
    return () => { stop = true; controls?.stop(); stream?.getTracks().forEach(t => t.stop()) }
  }, [scanOpen])
  
  const filtered = safeProducts.filter(p => {
    const nameStr = p?.name || '';
    const skuStr = p?.sku || '';
    const searchStr = search || '';
    
    return nameStr.toLowerCase().includes(searchStr.toLowerCase()) || 
           skuStr.toLowerCase().includes(searchStr.toLowerCase());
  })

  async function handleAdd(formData: FormData) {
    await createProduct(formData)
    setIsModalOpen(false)
    setPrefill(null)
  }

  async function handleEdit(formData: FormData) {
    await updateProduct(formData)
    setEditingProduct(null)
  }

  async function handleDelete(id: string) {
    if (confirm('Tem certeza que deseja excluir este produto?')) {
      const res = await deleteProduct(id)
      if (res && res.error) {
        alert(res.error)
      }
    }
  }

  return (
    <>
      <style>{`
        .mobile-cards { display: none; }
        .desktop-table { display: block; overflow-x: auto; }
        @media (max-width: 768px) {
          .desktop-table { display: none !important; }
          .mobile-cards { display: flex !important; flex-direction: column; gap: 16px; padding: 16px 0; }
        }
      `}</style>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontSize: '1.25rem', fontWeight: '700', color: 'var(--color-text)' }}>{title}</h1>
          <p style={{ color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>Gerencie o catálogo e estoque.</p>
          {type === 'PRODUCT' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', backgroundColor: 'var(--color-bg)', padding: '6px 12px', borderRadius: '6px', fontSize: '0.8rem', color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}>
                <Store size={14} />
                <span>https://digitalltech.vercel.app/loja</span>
              </div>
              <button 
                className="btn btn-outline" 
                style={{ padding: '6px 12px', fontSize: '0.8rem', gap: '6px', height: 'auto' }}
                onClick={() => {
                  navigator.clipboard.writeText('https://digitalltech.vercel.app/loja')
                  alert('Link da loja copiado!')
                }}
              >
                <Copy size={14} /> Copiar Link
              </button>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {type !== 'SERVICE' && (
            <button className="btn btn-outline" style={{ gap: '8px', whiteSpace: 'nowrap' }} onClick={() => { setScanMsg(''); setManualCode(''); setScanOpen(true) }}>
              <ScanBarcode size={18} /> Escanear
            </button>
          )}
          <button className="btn btn-primary" style={{ gap: '8px', whiteSpace: 'nowrap' }} onClick={() => { setPrefill(null); setIsModalOpen(true) }}>
            <Plus size={18} /> Novo Produto
          </button>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: '16px', marginBottom: '24px' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
            <input 
              type="text" 
              placeholder="Buscar produto por nome ou SKU..." 
              className="input" 
              style={{ paddingLeft: '40px' }} 
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="desktop-table">
          <table className="table" style={{ minWidth: '800px' }}>
            <thead>
              <tr>
                <th>Produto</th>
                <th>SKU</th>
                <th>Categoria</th>
                <th>Preço</th>
                <th>Estoque</th>
                <th>Vitrine Online</th>
                <th>Status</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(p => {
                let displayPhoto = p.photoUrl;
                if (!displayPhoto && p.photos) {
                  try {
                    const arr = JSON.parse(p.photos);
                    if (Array.isArray(arr) && arr.length > 0) displayPhoto = arr[0];
                  } catch(e) {}
                }
                return (
                <tr key={p.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div style={{ width: '40px', height: '40px', backgroundColor: 'var(--color-bg)', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)', overflow: 'hidden', flexShrink: 0 }}>
                        {displayPhoto ? (
                          <img src={displayPhoto} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <Package size={20} />
                        )}
                      </div>
                      <span style={{ fontWeight: '500' }}>{p.name}</span>
                    </div>
                  </td>
                  <td style={{ color: 'var(--color-text-muted)' }}>{p.sku || '-'}</td>
                  <td>
                    {p.category ? (
                      <span style={{ fontSize: '0.75rem', fontWeight: '500', color: '#475569', backgroundColor: '#f1f5f9', padding: '4px 8px', borderRadius: '4px' }}>
                        {p.category.name}
                      </span>
                    ) : '-'}
                  </td>
                  <td style={{ fontWeight: '500' }}>
                    {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(p.salePrice)}
                  </td>
                  <td>
                    <span style={{ fontWeight: '600', color: p.stock <= p.minStock ? 'var(--color-error)' : 'inherit' }}>
                      {p.stock}
                    </span> un
                  </td>
                  <td>
                    <label style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer', gap: '8px' }}>
                      <input 
                        type="checkbox" 
                        checked={p.showOnVitrine} 
                        onChange={(e) => toggleVitrineVisibility(p.id, e.target.checked)}
                        style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: 'var(--color-primary)' }}
                      />
                      <span style={{ fontSize: '0.75rem', fontWeight: '500', color: p.showOnVitrine ? 'var(--color-primary)' : 'var(--color-text-muted)' }}>
                        {p.showOnVitrine ? 'Ativo' : 'Oculto'}
                      </span>
                    </label>
                  </td>
                  <td>
                    {p.active ? (
                      <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--color-success)', backgroundColor: 'rgba(16, 185, 129, 0.1)', padding: '4px 8px', borderRadius: '4px' }}>Ativo</span>
                    ) : (
                      <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--color-text-muted)', backgroundColor: 'var(--color-bg)', padding: '4px 8px', borderRadius: '4px' }}>Inativo</span>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-primary)' }} onClick={() => setEditingProduct(p)} title="Editar">
                        <Edit size={18} />
                      </button>
                      <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-error)' }} onClick={() => handleDelete(p.id)} title="Excluir">
                        <Trash2 size={18} />
                      </button>
                    </div>
                  </td>
                </tr>
              )})}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '24px', color: 'var(--color-text-muted)' }}>
                    Nenhum produto encontrado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile View */}
        <div className="mobile-cards" style={{ padding: '0 16px' }}>
          {filtered.map(p => {
            let displayPhoto = p.photoUrl;
            if (!displayPhoto && p.photos) {
              try {
                const arr = JSON.parse(p.photos);
                if (Array.isArray(arr) && arr.length > 0) displayPhoto = arr[0];
              } catch(e) {}
            }
            return (
            <div key={p.id} style={{ border: '1px solid var(--color-border)', borderRadius: '12px', padding: '16px', backgroundColor: 'var(--color-surface)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                <div style={{ width: '48px', height: '48px', backgroundColor: 'var(--color-bg)', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-primary)', overflow: 'hidden', flexShrink: 0 }}>
                  {displayPhoto ? (
                    <img src={displayPhoto} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <Package size={24} />
                  )}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: '600', fontSize: '1rem', color: 'var(--color-text)' }}>{p.name}</div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', marginTop: '2px' }}>SKU: {p.sku || '-'}</div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-primary)' }} onClick={() => setEditingProduct(p)}>
                    <Edit size={18} />
                  </button>
                  <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-error)' }} onClick={() => handleDelete(p.id)}>
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                {p.category ? (
                  <span style={{ fontSize: '0.75rem', fontWeight: '500', color: '#475569', backgroundColor: '#f1f5f9', padding: '4px 8px', borderRadius: '4px' }}>
                    {p.category.name}
                  </span>
                ) : <span />}
                
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  {p.active ? (
                    <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--color-success)' }}>Ativo</span>
                  ) : (
                    <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--color-text-muted)' }}>Inativo</span>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 0', borderTop: '1px solid var(--color-border)', borderBottom: '1px solid var(--color-border)' }}>
                <span style={{ fontSize: '0.85rem', fontWeight: '600', color: 'var(--color-text)' }}>
                  Estoque: <span style={{ color: p.stock <= p.minStock ? 'var(--color-error)' : 'inherit' }}>{p.stock}</span> un
                </span>
                <span style={{ fontSize: '1.1rem', fontWeight: '800', color: 'var(--color-text)' }}>
                  {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(p.salePrice)}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: '500' }}>Loja Online:</span>
                <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', gap: '8px' }}>
                  <input 
                    type="checkbox" 
                    checked={p.showOnVitrine} 
                    onChange={(e) => toggleVitrineVisibility(p.id, e.target.checked)}
                    style={{ width: '16px', height: '16px', cursor: 'pointer', accentColor: 'var(--color-primary)' }}
                  />
                  <span style={{ fontSize: '0.75rem', fontWeight: '500', color: p.showOnVitrine ? 'var(--color-primary)' : 'var(--color-text-muted)' }}>
                    {p.showOnVitrine ? 'Visível' : 'Oculto'}
                  </span>
                </label>
              </div>
            </div>
          )})}
          {filtered.length === 0 && (
            <div style={{ textAlign: 'center', padding: '32px', color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>
              Nenhum produto encontrado.
            </div>
          )}
        </div>
      </div>

      {/* Modal de Leitura de Código de Barras */}
      {scanOpen && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 60 }}>
          <div className="modal-content">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ fontSize: '1.25rem', fontWeight: '600' }}>Escanear código de barras</h2>
              <button onClick={() => setScanOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            <div style={{ position: 'relative' }}>
              <video ref={videoRef} muted playsInline style={{ width: '100%', borderRadius: '8px', background: '#000', maxHeight: '300px', objectFit: 'cover' }} />
              <div style={{ position: 'absolute', left: '10%', right: '10%', top: '35%', bottom: '35%', border: '2px solid rgba(255,255,255,0.9)', borderRadius: '8px', pointerEvents: 'none', overflow: 'hidden' }}>
                {!scanBusy && <div className="scan-laser" />}
              </div>
            </div>
            <div style={{ marginTop: '10px' }}>
              <span className="scan-status">{scanBusy ? 'Buscando produto...' : 'Escaneando...'}</span>
              <p style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>Deixe o código dentro da moldura, reto e bem iluminado. A leitura é automática.</p>
            </div>
            <label className="btn btn-primary" style={{ marginTop: '12px', cursor: 'pointer', gap: '8px' }}>
              <ScanBarcode size={18} /> Tirar foto do código
              <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={e => { handlePhoto(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            <form onSubmit={e => { e.preventDefault(); handleCode(manualCode) }} style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
              <input className="input" autoFocus value={manualCode} onChange={e => setManualCode(e.target.value)} placeholder="Ou digite / use o leitor USB" inputMode="numeric" />
              <button type="submit" className="btn btn-primary" disabled={scanBusy}>Buscar</button>
            </form>
            {scanMsg && <p style={{ marginTop: '12px', fontSize: '0.875rem', color: 'var(--color-text-muted)' }}>{scanMsg}</p>}
          </div>
        </div>
      )}

      {/* Modal de Cadastro */}
      {isModalOpen && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
          <div className="modal-content">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ fontSize: '1.25rem', fontWeight: '600' }}>{type === 'SERVICE' ? 'Novo Serviço' : 'Novo Produto / Peça'}</h2>
              <button onClick={() => setIsModalOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            
            <form key={prefill?.barcode || 'new'} action={handleAdd} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <input type="hidden" name="type" value={type} />
              <input type="hidden" name="barcode" value={prefill?.barcode || ''} />
              {prefill && (
                <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
                  Código {prefill.barcode}: {prefill.found ? `dados preenchidos (${prefill.source}). Confira e informe o preço.` : 'produto não encontrado nas bases, preencha manualmente.'}
                </p>
              )}
              
              {type !== 'SERVICE' && (
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Fotos do Produto</label>
                  <ImageUploader onChange={() => {}} />
                </div>
              )}

              <div className="grid-responsive-2">
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>{type === 'SERVICE' ? 'Nome do Serviço *' : 'Nome do Produto *'}</label>
                  <input name="name" type="text" className="input" required defaultValue={prefill?.name || ''} placeholder={type === 'SERVICE' ? "Ex: Troca de Tela" : "Ex: Tela iPhone 11 Original"} />
                </div>
                {type !== 'SERVICE' && (
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Categoria</label>
                    <input name="category" type="text" className="input" list="category-list" defaultValue={prefill?.category || ''} placeholder="Ex: Telas, Capinhas..." />
                    <datalist id="category-list">
                      {safeCategories.map(c => (
                        <option key={c.id} value={c.name} />
                      ))}
                    </datalist>
                  </div>
                )}
              </div>
              
              {type !== 'SERVICE' && (
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Descrição do Produto</label>
                  <textarea name="description" className="input" rows={3} defaultValue={prefill?.description || ''} placeholder="Descreva os detalhes do produto, como cor, tamanho, armazenamento..." style={{ resize: 'vertical' }}></textarea>
                </div>
              )}
              
              {type !== 'SERVICE' && (
                <div className="grid-responsive-3">
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Código / SKU</label>
                    <input name="sku" type="text" className="input" placeholder="Opcional" />
                  </div>
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>NCM</label>
                    <input name="ncm" type="text" className="input" defaultValue={prefill?.ncm || ''} placeholder="Ex: 85177010" />
                  </div>
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Estoque Inicial</label>
                    <input name="stock" type="number" className="input" defaultValue="0" min="0" />
                  </div>
                </div>
              )}

              <div className={type === 'SERVICE' ? "" : "grid-responsive-2"}>
                {type !== 'SERVICE' && (
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Custo (R$)</label>
                    <input name="costPrice" type="number" step="0.01" className="input" defaultValue="0.00" />
                  </div>
                )}
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>{type === 'SERVICE' ? 'Valor (R$)' : 'Preço de Venda (R$)'}</label>
                  <input name="salePrice" type="number" step="0.01" className="input" defaultValue="0.00" />
                </div>
              </div>

              {type !== 'SERVICE' && (
                <div style={{ backgroundColor: 'var(--color-bg)', padding: '16px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <input type="checkbox" name="showOnVitrine" id="showOnVitrine" value="true" defaultChecked style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }} />
                  <div>
                    <label htmlFor="showOnVitrine" style={{ fontWeight: '600', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}><Store size={16} /> Exibir na Vitrine Online</label>
                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>O produto ficará visível e disponível para compra na loja pública.</span>
                  </div>
                </div>
              )}

              <button type="submit" className="btn btn-primary" style={{ marginTop: '16px', padding: '12px' }}>{type === 'SERVICE' ? 'Salvar Serviço' : 'Salvar Produto'}</button>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Edição */}
      {editingProduct && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
          <div className="modal-content">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <h2 style={{ fontSize: '1.25rem', fontWeight: '600' }}>{type === 'SERVICE' ? 'Editar Serviço' : 'Editar Produto'}</h2>
              <button onClick={() => setEditingProduct(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={20} /></button>
            </div>

            <form action={handleEdit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <input type="hidden" name="id" value={editingProduct.id} />
              <input type="hidden" name="type" value={editingProduct.type} />

              {type !== 'SERVICE' && (
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Fotos do Produto</label>
                  <ImageUploader
                    initialPhotos={(() => {
                      try { return JSON.parse(editingProduct.photos || '[]') } catch { return [] }
                    })()}
                    onChange={() => {}}
                  />
                </div>
              )}

              <div className="grid-responsive-2">
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>{type === 'SERVICE' ? 'Nome do Serviço *' : 'Nome do Produto *'}</label>
                  <input name="name" type="text" className="input" required defaultValue={editingProduct.name} />
                </div>
                {type !== 'SERVICE' && (
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Categoria</label>
                    <input name="category" type="text" className="input" list="edit-category-list" defaultValue={editingProduct.category?.name || ''} />
                    <datalist id="edit-category-list">
                      {safeCategories.map(c => (
                        <option key={c.id} value={c.name} />
                      ))}
                    </datalist>
                  </div>
                )}
              </div>

              {type !== 'SERVICE' && (
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Descrição</label>
                  <textarea name="description" className="input" rows={3} defaultValue={editingProduct.description || ''} style={{ resize: 'vertical' }}></textarea>
                </div>
              )}

              {type !== 'SERVICE' && (
                <div className="grid-responsive-3">
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Código / SKU</label>
                    <input name="sku" type="text" className="input" defaultValue={editingProduct.sku || ''} />
                  </div>
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>NCM</label>
                    <input name="ncm" type="text" className="input" defaultValue={editingProduct.ncm || ''} />
                  </div>
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Estoque atual</label>
                    <input name="stock" type="number" min="0" className="input" defaultValue={editingProduct.stock} />
                  </div>
                </div>
              )}

              <div className={type === 'SERVICE' ? "" : "grid-responsive-2"}>
                {type !== 'SERVICE' && (
                  <div>
                    <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>Custo (R$)</label>
                    <input name="costPrice" type="number" step="0.01" className="input" defaultValue={editingProduct.costPrice} />
                  </div>
                )}
                <div>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '0.875rem', fontWeight: '500' }}>{type === 'SERVICE' ? 'Valor (R$)' : 'Preço de Venda (R$)'}</label>
                  <input name="salePrice" type="number" step="0.01" className="input" defaultValue={editingProduct.salePrice} />
                </div>
              </div>

              {type !== 'SERVICE' && (
                <div style={{ backgroundColor: 'var(--color-bg)', padding: '16px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <input type="checkbox" name="showOnVitrine" id="editShowOnVitrine" value="true" defaultChecked={editingProduct.showOnVitrine} style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }} />
                  <div>
                    <label htmlFor="editShowOnVitrine" style={{ fontWeight: '600', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}><Store size={16} /> Exibir na Vitrine Online</label>
                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>O produto ficará visível e disponível para compra na loja pública.</span>
                  </div>
                </div>
              )}

              <button type="submit" className="btn btn-primary" style={{ marginTop: '16px', padding: '12px' }}>Salvar Alterações</button>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
