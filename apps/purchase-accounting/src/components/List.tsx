import { useEffect, useState } from 'react';
import { statusRank } from '@/lib/delivery-status';
import { calculateSnackBudget } from '@/lib/snack-budget';
import { Plus, Trash2, MoreVertical, Undo, Archive as ArchiveIcon, ArrowUpDown, Camera, ClipboardPaste } from 'lucide-react';
import { List as ListType, ExpenseCard as ExpenseCardType, Tag } from '@/types';
import { ExpenseCard } from './ExpenseCard';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { cn } from '@/lib/utils';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { toast } from 'sonner';

interface ListProps {
  list: ListType;
  tags: Tag[];
  snackBudgetPerPerson: number;
  snackBudgetRateReady: boolean;
  purchaseSuggestions?: PurchaseSuggestion[];
  onUpdateList: (id: string, updates: Partial<ListType>) => void;
  onAddCard: () => void;
  onAddSuggestedCard?: (suggestion: PurchaseSuggestion) => void;
  onUpdateCard: (cardId: string, updates: Partial<ExpenseCardType>) => void;
  onDeleteCards: (cardIds: string[]) => void;
  onRestoreCard: () => void;
  canRestoreCard: boolean;
  dragHandleProps?: any;
  onArchive?: () => void;
}

export interface PurchaseSuggestion {
  itemName: string;
  tagId: string;
  tagName: string;
  tagColor: string;
  lastAmount: number;
  nextPurchaseDate: Date;
  averageDaysBetween: number;
}

export function List({ 
  list, 
  tags, 
  snackBudgetPerPerson,
  snackBudgetRateReady,
  purchaseSuggestions = [],
  onUpdateList, 
  onAddCard,
  onAddSuggestedCard,
  onUpdateCard,
  onDeleteCards,
  onRestoreCard,
  canRestoreCard,
  dragHandleProps,
  onArchive
}: ListProps) {
  const [isEditingName, setIsEditingName] = useState(false);
  const [tempName, setTempName] = useState(list.name);
  const [isDeleteMode, setIsDeleteMode] = useState(false);
  const [selectedCards, setSelectedCards] = useState<Set<string>>(new Set());
  const [editingBudget, setEditingBudget] = useState<'neihu' | 'ruiguang' | null>(null);
  const [tempBudget, setTempBudget] = useState('');
  const suggestionStorageKey = `purchase-suggestions-open:${list.id}`;
  const [areSuggestionsOpen, setAreSuggestionsOpen] = useState(false);

  const { setNodeRef } = useDroppable({
    id: list.id,
  });

  useEffect(() => {
    const savedState = window.localStorage.getItem(suggestionStorageKey);
    setAreSuggestionsOpen(savedState === 'open');
  }, [suggestionStorageKey]);

  // 排除 excluded 狀態的卡片計算總額
  const totalAmount = list.cards
    .filter(card => card.status !== 'excluded')
    .reduce((sum, card) => sum + card.amount, 0);

  const snackCards = list.cards.filter(card => card.content.includes('零食'));
  
  const neihuSnackTotal = snackCards
    .filter(card => {
      const tag = tags.find(t => t.id === card.tagId);
      return tag?.name === '內湖';
    })
    .reduce((sum, card) => sum + card.amount, 0);

  const ruiguangSnackTotal = snackCards
    .filter(card => {
      const tag = tags.find(t => t.id === card.tagId);
      return tag?.name === '瑞光';
    })
    .reduce((sum, card) => sum + card.amount, 0);

  const neihuBudget = list.snackBudget?.neihu ?? 0;
  const ruiguangBudget = list.snackBudget?.ruiguang ?? 0;
  const neihuRemaining = neihuBudget - neihuSnackTotal;
  const ruiguangRemaining = ruiguangBudget - ruiguangSnackTotal;
  const displayedNeihuBudget = list.snackBudget ? neihuRemaining : 0;
  const displayedRuiguangBudget = list.snackBudget ? ruiguangRemaining : 0;

  const handlePasteSnackBudget = async () => {
    if (!snackBudgetRateReady) return;
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      text = window.prompt('請貼上當月同仁名單（可從 Excel 或文字檔貼上）') || '';
    }

    try {
      const snackBudget = calculateSnackBudget(text, snackBudgetPerPerson);
      onUpdateList(list.id, { snackBudget });
      toast.success(`已依 ${snackBudget.employeeCount} 位同仁、每人 $${snackBudgetPerPerson} 計算當月預算`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '預算計算失敗');
    }
  };

  const startBudgetEdit = (store: 'neihu' | 'ruiguang') => {
    setEditingBudget(store);
    setTempBudget(String(list.snackBudget?.[store] ?? 0));
  };

  const saveManualBudget = (store: 'neihu' | 'ruiguang') => {
    const value = Number.parseInt(tempBudget.replace(/,/g, ''), 10);
    if (!Number.isFinite(value) || value < 0) {
      toast.error('請輸入正確的預算金額');
      setEditingBudget(null);
      return;
    }

    const currentBudget = list.snackBudget || {
      employeeCount: 0,
      total: 0,
      neihu: 0,
      ruiguang: 0,
      updatedAt: '',
    };
    const nextBudget = {
      ...currentBudget,
      [store]: value,
      total: store === 'neihu' ? value + currentBudget.ruiguang : currentBudget.neihu + value,
      updatedAt: new Date().toISOString(),
    };
    setEditingBudget(null);
    onUpdateList(list.id, { snackBudget: nextBudget });
  };

  const handleNameSubmit = () => {
    onUpdateList(list.id, { name: tempName });
    setIsEditingName(false);
  };

  const handleDeleteSelected = () => {
    onDeleteCards(Array.from(selectedCards));
    setSelectedCards(new Set());
    setIsDeleteMode(false);
  };

  const toggleCardSelection = (cardId: string) => {
    const newSelected = new Set(selectedCards);
    if (newSelected.has(cardId)) {
      newSelected.delete(cardId);
    } else {
      newSelected.add(cardId);
    }
    setSelectedCards(newSelected);
  };

  const handleSortCards = () => {
    const sortedCards = list.cards
      .map((card, originalIndex) => ({ card, originalIndex }))
      .sort((a, b) => {
        const rankDiff = statusRank(a.card.status) - statusRank(b.card.status);
        return rankDiff || a.originalIndex - b.originalIndex;
      })
      .map(({ card }, index) => ({ ...card, order: index }));
    onUpdateList(list.id, { cards: sortedCards });
  };

  const handleToggleSuggestions = () => {
    setAreSuggestionsOpen((current) => {
      const next = !current;
      window.localStorage.setItem(suggestionStorageKey, next ? 'open' : 'closed');
      return next;
    });
  };

  const handleScreenshot = async () => {
    try {
      // Export the complete drawer snapshot. Filtering by status could remove an
      // entire store when that store's cards happened to share the same status.
      const screenshotCards = [...list.cards].sort((a, b) => a.order - b.order);

      // 創建canvas - iPhone 15 Pro寬度375px
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { 
        alpha: false, // 不透明背景，PNG更小
        desynchronized: true // 提高性能
      });

      if (!ctx) {
        throw new Error('Canvas not supported');
      }

      // 多列佈局參數 (邏輯尺寸)
      const TARGET_CARDS_PER_COLUMN = 10;
      const MAX_COLUMNS = 2;
      const CARD_HEIGHT = 30;       // 每張卡片高度
      const HEADER_HEIGHT = 80;     // 標題區高度
      const PADDING = 15;           // 邊距
      const COLUMN_GAP = 5;         // 列間距
      const CARD_PADDING = 8;       // 卡片內邊距
      const MAX_CONTENT_CHARS = 9;  // 內容文字最多顯示9個中文字元

      // 設置字體以計算寬度
      ctx.font = '14px -apple-system, BlinkMacSystemFont, sans-serif';
      
      // 計算單張卡片的寬度
      // 日期寬度（假設最長為 "12/31"）
      const sampleDate = '12/31';
      const dateWidth = ctx.measureText(sampleDate).width;
      
      // 9個中文字元的寬度
      const sampleChinese = '中';
      const chineseCharWidth = ctx.measureText(sampleChinese).width;
      const contentWidth = chineseCharWidth * MAX_CONTENT_CHARS;
      
      // 金額寬度（假設最長為 "$999,999"）
      ctx.font = 'bold 14px -apple-system, BlinkMacSystemFont, sans-serif';
      const sampleAmount = '$999,999';
      const amountWidth = ctx.measureText(sampleAmount).width;
      
      // 單張卡片寬度 = 左邊距 + 日期 + 間距 + 內容(9字) + 間距 + 金額 + 右邊距
      const singleCardWidth = CARD_PADDING + dateWidth + 8 + contentWidth + 8 + amountWidth + CARD_PADDING;

      // 最多使用兩欄，超過 20 筆時改向下延伸，避免 iOS 裁掉過寬畫布。
      const totalColumns = Math.max(
        1,
        Math.min(MAX_COLUMNS, Math.ceil(screenshotCards.length / TARGET_CARDS_PER_COLUMN))
      );
      const cardsPerColumn = Math.max(1, Math.ceil(screenshotCards.length / totalColumns));
      
      // 動態計算圖片寬度 = 左邊距 + (單列寬度 × 列數) + (列間距 × (列數-1)) + 右邊距
      const imageWidth = PADDING + (singleCardWidth * totalColumns) + (COLUMN_GAP * (totalColumns - 1)) + PADDING;
      
      // 確保最小寬度為375px（iPhone寬度）
      const finalImageWidth = Math.max(imageWidth, 375);

      // 高度依實際行數增加，確保每張卡片都在畫布範圍內。
      const imageHeight = HEADER_HEIGHT + (cardsPerColumn * CARD_HEIGHT) + (PADDING * 2);

      // 在 iOS 畫布限制內盡量保留 3 倍解析度，長圖則自動降低倍率。
      const maxCanvasDimension = 8192;
      const maxCanvasPixels = 16_000_000;
      const dimensionScale = Math.min(maxCanvasDimension / finalImageWidth, maxCanvasDimension / imageHeight);
      const areaScale = Math.sqrt(maxCanvasPixels / (finalImageWidth * imageHeight));
      const scale = Math.max(1, Math.min(3, dimensionScale, areaScale));

      // 設置canvas實際尺寸 (高DPI)
      canvas.width = Math.ceil(finalImageWidth * scale);
      canvas.height = Math.ceil(imageHeight * scale);

      // 縮放繪圖上下文
      ctx.scale(scale, scale);

      // 啟用文字平滑
      ctx.textBaseline = 'middle';
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // 與清單使用相同的淺色配色。
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, finalImageWidth, imageHeight);

      // 繪製標題區域
      ctx.fillStyle = '#1d2230';
      ctx.font = 'bold 20px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(list.name, PADDING, 35);

      ctx.fillStyle = '#158367';
      ctx.font = 'bold 18px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillText(`總金額: $${totalAmount.toLocaleString('zh-TW')}`, PADDING, 65);

      // 繪製分隔線
      ctx.strokeStyle = '#dde3eb';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PADDING, HEADER_HEIGHT);
      ctx.lineTo(finalImageWidth - PADDING, HEADER_HEIGHT);
      ctx.stroke();

      // 繪製多列卡片
      for (let col = 0; col < totalColumns; col++) {
        const columnStartX = PADDING + (col * (singleCardWidth + COLUMN_GAP));
        const columnCards = screenshotCards.slice(col * cardsPerColumn, (col + 1) * cardsPerColumn);

        columnCards.forEach((card, rowIndex) => {
          const yOffset = HEADER_HEIGHT + PADDING + (rowIndex * CARD_HEIGHT);
          const cardCenterY = yOffset + CARD_HEIGHT / 2;

          // 卡片背景 (極淺色)
          ctx.fillStyle = '#f5f7fa';
          ctx.fillRect(columnStartX, yOffset, singleCardWidth, CARD_HEIGHT - 2);

          // 準備文字內容
          const dateText = card.date || '--/--';
          const contentText = card.content || '未命名項目';
          const amountText = `$${card.amount.toLocaleString('zh-TW')}`;

          // 設置字體
          ctx.font = '14px -apple-system, BlinkMacSystemFont, sans-serif';
          
          // 計算各部分的寬度
          const actualDateWidth = ctx.measureText(dateText).width;
          ctx.font = 'bold 14px -apple-system, BlinkMacSystemFont, sans-serif';
          const actualAmountWidth = ctx.measureText(amountText).width;

          // 繪製日期 (藍色, 靠左)
          ctx.font = '14px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.fillStyle = '#52647b';
          ctx.textAlign = 'left';
          ctx.fillText(dateText, columnStartX + CARD_PADDING, cardCenterY);

          // 繪製內容，緊接在日期後面。
          ctx.fillStyle = '#1d2230';
          ctx.textAlign = 'left';
          
          // 限制內容文字最多顯示9個中文字元
          let displayContent = contentText;
          if (contentText.length > MAX_CONTENT_CHARS) {
            displayContent = contentText.substring(0, MAX_CONTENT_CHARS) + '...';
          }

          // 內容位置：緊接在日期後面，靠左對齊
          const contentX = columnStartX + CARD_PADDING + actualDateWidth + 8; // 日期位置 + 日期寬度 + 間距
          if (displayContent) {
            ctx.fillText(displayContent, contentX, cardCenterY);
          }

          // 繪製金額，靠右。
          ctx.fillStyle = '#1d2230';
          ctx.textAlign = 'right';
          ctx.font = 'bold 14px -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.fillText(amountText, columnStartX + singleCardWidth - CARD_PADDING, cardCenterY);

          // 重置文字對齊
          ctx.textAlign = 'left';
        });
      }

      // 轉換為PNG (無損壓縮，更清晰)
      const imageDataUrl = canvas.toDataURL('image/png');

      // 保存到相簿 (iOS)
      if (navigator.share && /iPad|iPhone|iPod/.test(navigator.userAgent)) {
        const blob = await fetch(imageDataUrl).then(res => res.blob());
        const file = new File([blob], `${list.name}_記帳明細.png`, { type: 'image/png' });

        try {
          await navigator.share({
            files: [file],
            title: `${list.name} 記帳明細`,
            text: `${list.name} 總金額: $${totalAmount.toLocaleString('zh-TW')}`,
          });
        } catch (error) {
          console.log('分享取消或失敗，使用下載方式');
          const link = document.createElement('a');
          link.href = imageDataUrl;
          link.download = `${list.name}_記帳明細.png`;
          link.click();
        }
      } else {
        const link = document.createElement('a');
        link.href = imageDataUrl;
        link.download = `${list.name}_記帳明細.png`;
        link.click();
      }

      toast.success(`已輸出全部 ${screenshotCards.length} 張卡片`);

    } catch (error) {
      console.error('截圖失敗:', error);
      alert('截圖失敗，請稍後再試。錯誤：' + error.message);
    }
  };

  return (
    <div data-list-id={list.id} className="flex-shrink-0 w-full h-full min-h-0 bg-card rounded-lg shadow-sm border border-border flex flex-col">
      <div className="p-4 border-b border-border flex-shrink-0">
        <div className="flex items-start justify-between mb-3">
          <div className="flex-1">
            {isEditingName ? (
              <Input
                value={tempName}
                onChange={(e) => setTempName(e.target.value)}
                onBlur={handleNameSubmit}
                onKeyDown={(e) => e.key === 'Enter' && handleNameSubmit()}
                className="h-9 font-semibold"
                autoFocus
              />
            ) : (
              <button
                onClick={() => setIsEditingName(true)}
                className="font-semibold text-lg hover:text-primary transition-colors"
              >
                {list.name}
              </button>
            )}
          </div>

          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={onAddCard}
              className="h-8 w-8"
            >
              <Plus className="w-4 h-4" />
            </Button>
            
            <Button
              variant="ghost"
              size="icon"
              onClick={onRestoreCard}
              disabled={!canRestoreCard}
              className="h-8 w-8"
            >
              <Undo className="w-4 h-4" />
            </Button>

            <Button
              variant={isDeleteMode ? "destructive" : "ghost"}
              size="icon"
              onClick={() => {
                if (isDeleteMode && selectedCards.size > 0) {
                  handleDeleteSelected();
                } else {
                  setIsDeleteMode(!isDeleteMode);
                  setSelectedCards(new Set());
                }
              }}
              className="h-8 w-8"
            >
              <Trash2 className="w-4 h-4" />
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8">
                  <MoreVertical className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={handleSortCards}>
                  <ArrowUpDown className="w-4 h-4 mr-2" />
                  排序卡片
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleScreenshot}>
                  <Camera className="w-4 h-4 mr-2" />
                  輸出截圖
                </DropdownMenuItem>
                {onArchive && (
                  <DropdownMenuItem onClick={onArchive}>
                    <ArchiveIcon className="w-4 h-4 mr-2" />
                    封存欄位
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="text-2xl font-bold text-primary">
            ${totalAmount.toLocaleString('zh-TW')}
          </div>
          <div className="flex items-center gap-2">
            {(list.snackBudget?.employeeCount ?? 0) > 0 && (
              <span className="text-xs text-muted-foreground whitespace-nowrap" title="貼上名單的人數（重複姓名只計一次）">
                {list.snackBudget!.employeeCount} 人
              </span>
            )}
            <Button
              variant="outline"
              size="icon"
              onClick={handlePasteSnackBudget}
              disabled={!snackBudgetRateReady}
              className="h-8 w-8 shrink-0"
              aria-label="貼上當月同仁名單並計算預算"
              title="貼上當月同仁名單並計算預算"
            >
              <ClipboardPaste className="h-4 w-4" />
            </Button>
            <div className="grid grid-cols-[auto_auto] items-center justify-end gap-x-2 text-right text-xs">
              <span>內湖</span>
              {editingBudget === 'neihu' ? (
                <Input
                  value={tempBudget}
                  onChange={(event) => setTempBudget(event.target.value)}
                  onBlur={() => saveManualBudget('neihu')}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') saveManualBudget('neihu');
                    if (event.key === 'Escape') setEditingBudget(null);
                  }}
                  className="h-6 w-16 px-1 py-0 text-right text-xs tabular-nums"
                  inputMode="numeric"
                  aria-label="內湖當月預算"
                  autoFocus
                />
              ) : (
                <button
                  type="button"
                  onClick={() => startBudgetEdit('neihu')}
                  className={`text-right tabular-nums hover:text-primary ${displayedNeihuBudget < 0 ? 'text-red-500' : ''}`}
                  title="點擊編輯內湖當月預算"
                >
                  ${displayedNeihuBudget.toLocaleString('zh-TW')}
                </button>
              )}
              <span>瑞光</span>
              {editingBudget === 'ruiguang' ? (
                <Input
                  value={tempBudget}
                  onChange={(event) => setTempBudget(event.target.value)}
                  onBlur={() => saveManualBudget('ruiguang')}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') saveManualBudget('ruiguang');
                    if (event.key === 'Escape') setEditingBudget(null);
                  }}
                  className="h-6 w-16 px-1 py-0 text-right text-xs tabular-nums"
                  inputMode="numeric"
                  aria-label="瑞光當月預算"
                  autoFocus
                />
              ) : (
                <button
                  type="button"
                  onClick={() => startBudgetEdit('ruiguang')}
                  className={`text-right tabular-nums hover:text-primary ${displayedRuiguangBudget < 0 ? 'text-red-500' : ''}`}
                  title="點擊編輯瑞光當月預算"
                >
                  ${displayedRuiguangBudget.toLocaleString('zh-TW')}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {purchaseSuggestions.length > 0 && (
        <div className="mx-4 mt-3 flex-shrink-0 rounded-lg border border-primary/30 bg-primary/5 p-2">
          <button
            type="button"
            onClick={handleToggleSuggestions}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <div className="text-xs font-bold text-primary">本月建議採購</div>
            <div className="text-[10px] text-muted-foreground">
              {purchaseSuggestions.length} 項 · {areSuggestionsOpen ? '收起' : '展開'}
            </div>
          </button>
          {areSuggestionsOpen && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {purchaseSuggestions.map((suggestion) => (
                <button
                  key={`${suggestion.tagId}-${suggestion.itemName}`}
                  type="button"
                  onClick={() => onAddSuggestedCard?.(suggestion)}
                  className="max-w-full rounded-md border-2 bg-background px-2 py-1 text-left text-xs font-semibold text-foreground shadow-sm active:scale-[0.99]"
                  style={{ borderColor: `hsl(var(--tag-${suggestion.tagColor}))` }}
                  title={`預估 ${suggestion.nextPurchaseDate.getMonth() + 1}/${suggestion.nextPurchaseDate.getDate()}，平均 ${suggestion.averageDaysBetween} 天`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="h-2 w-2 flex-shrink-0 rounded-full"
                      style={{ backgroundColor: `hsl(var(--tag-${suggestion.tagColor}))` }}
                    />
                    <span className="truncate">+ {suggestion.itemName}</span>
                  </span>
                  <span className="block text-[10px] font-medium text-muted-foreground">
                    {suggestion.tagName} · 預估 {suggestion.nextPurchaseDate.getMonth() + 1}/{suggestion.nextPurchaseDate.getDate()}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        ref={setNodeRef}
        data-card-scroll="true"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2 py-3 sm:p-4 space-y-2 touch-pan-y"
      >
        <SortableContext items={list.cards.map(c => c.id)} strategy={verticalListSortingStrategy}>
          {list.cards.map((card) => (
            <ExpenseCard
              key={card.id}
              card={card}
              tags={tags}
              onUpdate={onUpdateCard}
              isDeleteMode={isDeleteMode}
              isSelected={selectedCards.has(card.id)}
              onSelect={() => toggleCardSelection(card.id)}
            />
          ))}
        </SortableContext>
      </div>
    </div>
  );
}
