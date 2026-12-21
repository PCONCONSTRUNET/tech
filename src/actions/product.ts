'use server'

import prisma from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import { requireAuth, requireRole, getDbUser } from '@/lib/auth-check'

export async function getProducts(type?: string) {
  const whereClause = type ? { type } : {}
  return prisma.product.findMany({
    where: whereClause,
    orderBy: { createdAt: 'desc' },
    include: { category: true }
  })
}

export async function getCategories() {
  return prisma.category.findMany({
    orderBy: { name: 'asc' }
  })
}

export async function createProduct(formData: FormData) {
  let userId = undefined;
  try {
    const dbUser = await getDbUser()
    if (dbUser) userId = dbUser.id
    await requireRole(['ADMIN', 'VENDEDOR'])
  } catch (e: any) {
    return { error: e.message }
  }

  const name = formData.get('name') as string
  const sku = formData.get('sku') as string
  const salePrice = parseFloat(formData.get('salePrice') as string || '0')
  const costPrice = parseFloat(formData.get('costPrice') as string || '0')
  const stock = parseInt(formData.get('stock') as string || '0', 10)
  const ncm = formData.get('ncm') as string || null
  const categoryName = formData.get('category') as string
  const showOnVitrine = formData.get('showOnVitrine') === 'true'
  const type = formData.get('type') as string || 'PRODUCT'
  const photos = formData.get('photos') as string || null
  const description = formData.get('description') as string || null
  const barcode = (formData.get('barcode') as string || '').trim() || null

  if (!name) return { error: 'O nome do produto é obrigatório' }

  try {
    let categoryId = null;
    if (categoryName) {
      let category = await prisma.category.findFirst({
        where: { name: categoryName }
      })
      if (!category) {
        category = await prisma.category.create({
          data: { name: categoryName }
        })
      }
      categoryId = category.id;
    }

    const created = await prisma.product.create({
      data: { 
        name, 
        description,
        sku, 
        barcode,
        salePrice, 
        costPrice, 
        stock,
        ncm,
        categoryId,
        showOnVitrine,
        type,
        photos
      }
    })

    if (stock > 0) {
      await prisma.stockMovement.create({
        data: {
          productId: created.id,
          quantity: stock,
          type: 'ENTRADA',
          origin: 'COMPRA',
          userId: userId,
          notes: 'Estoque inicial no cadastro'
        }
      })
    }

    revalidatePath('/painel', 'layout')
    return { success: true }
  } catch (error) {
    return { error: 'Erro ao cadastrar produto' }
  }
}

export async function deleteProduct(id: string) {
  try {
    await requireRole(['ADMIN', 'VENDEDOR'])
  } catch (e: any) {
    return { error: 'Acesso negado para excluir produtos.' }
  }

  try {
    await prisma.product.delete({ where: { id } })
    revalidatePath('/painel', 'layout')
    return { success: true }
  } catch (error: any) {
    if (error.code === 'P2003') {
      return { error: 'Este produto não pode ser excluído pois já foi utilizado em vendas, orçamentos ou ordens de serviço. Você pode inativá-lo editando o produto.' }
    }
    return { error: 'Erro ao excluir produto. Tente inativá-lo.' }
  }
}

export async function toggleVitrineVisibility(id: string, showOnVitrine: boolean) {
  try {
    await prisma.product.update({
      where: { id },
      data: { showOnVitrine }
    })
    revalidatePath('/painel', 'layout')
    return { success: true }
  } catch (error) {
    return { error: 'Erro ao atualizar visibilidade na vitrine' }
  }
}

export async function updateProduct(formData: FormData) {
  try {
    await requireRole(['ADMIN', 'VENDEDOR'])
  } catch (e: any) {
    return { error: e.message }
  }

  const id = formData.get('id') as string
  const name = formData.get('name') as string
  const sku = formData.get('sku') as string || null
  const salePrice = parseFloat(formData.get('salePrice') as string || '0')
  const costPrice = parseFloat(formData.get('costPrice') as string || '0')
  const ncm = formData.get('ncm') as string || null
  const description = formData.get('description') as string || null
  const categoryName = formData.get('category') as string
  const showOnVitrine = formData.get('showOnVitrine') === 'true'
  const photos = formData.get('photos') as string || null
  const stock = parseInt(formData.get('stock') as string || '0', 10)

  if (!id) return { error: 'ID do produto inválido' }
  if (!name) return { error: 'O nome é obrigatório' }

  try {
    let categoryId = null;
    if (categoryName) {
      let category = await prisma.category.findFirst({ where: { name: categoryName } })
      if (!category) {
        category = await prisma.category.create({ data: { name: categoryName } })
      }
      categoryId = category.id
    }

    await prisma.product.update({
      where: { id },
      data: { name, sku, salePrice, costPrice, ncm, description, categoryId, showOnVitrine, photos, stock }
    })

    revalidatePath('/painel', 'layout')
    return { success: true }
  } catch (error) {
    return { error: 'Erro ao atualizar produto' }
  }
}

export type BarcodeLookup = {
  existing?: { id: string; name: string }
  data?: { name: string; description: string; category: string; ncm: string }
  source?: string
  error?: string
}

// Busca dados do produto pelo código de barras.
// 1) produtos já cadastrados na loja; 2) Cosmos (opcional, só se COSMOS_TOKEN existir); 3) bases gratuitas sem chave.
export async function lookupBarcode(rawCode: string): Promise<BarcodeLookup> {
  try {
    await requireRole(['ADMIN', 'VENDEDOR'])
  } catch (e: any) {
    return { error: e.message }
  }

  const code = (rawCode || '').replace(/\D/g, '')
  if (code.length < 8 || code.length > 14) return { error: 'Código de barras inválido' }

  const existing = await prisma.product.findFirst({
    where: { barcode: code },
    select: { id: true, name: true }
  })
  if (existing) return { existing }

  const token = process.env.COSMOS_TOKEN
  if (token) {
    try {
      const res = await fetch(`https://api.cosmos.bluesoft.com.br/gtins/${code}.json`, {
        headers: { 'X-Cosmos-Token': token, 'User-Agent': 'Cosmos-API-Request' },
        cache: 'no-store'
      })
      if (res.ok) {
        const j = await res.json()
        if (j?.description) {
          return {
            source: 'Cosmos',
            data: {
              name: j.description,
              description: j.brand?.name ? `Marca: ${j.brand.name}` : '',
              category: j.gpc?.description || '',
              ncm: j.ncm?.code || ''
            }
          }
        }
      }
    } catch {}
  }

  // Open Food Facts / Open Products Facts / Open Beauty Facts (gratuitas, sem chave)
  for (const [host, label] of [
    ['world.openfoodfacts.org', 'Open Food Facts'],
    ['world.openproductsfacts.org', 'Open Products Facts'],
    ['world.openbeautyfacts.org', 'Open Beauty Facts']
  ]) {
    try {
      const res = await fetch(`https://${host}/api/v2/product/${code}.json`, { cache: 'no-store' })
      if (!res.ok) continue
      const j = await res.json()
      const p = j?.product
      if (j?.status === 1 && p?.product_name) {
        return {
          source: label,
          data: {
            name: [p.product_name, p.quantity].filter(Boolean).join(' '),
            description: p.brands ? `Marca: ${p.brands}` : '',
            category: (p.categories || '').split(',')[0]?.trim() || '',
            ncm: ''
          }
        }
      }
    } catch {}
  }

  // UPCitemdb (plano de teste gratuito, sem chave, ~100 consultas/dia; bom para eletrônicos e acessórios)
  try {
    const res = await fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${code}`, { cache: 'no-store' })
    if (res.ok) {
      const j = await res.json()
      const it = j?.items?.[0]
      if (it?.title) {
        return {
          source: 'UPCitemdb',
          data: {
            name: it.title,
            description: it.brand ? `Marca: ${it.brand}` : (it.description || ''),
            category: (it.category || '').split('>').pop()?.trim() || '',
            ncm: ''
          }
        }
      }
    }
  } catch {}

  return { data: undefined }
}
