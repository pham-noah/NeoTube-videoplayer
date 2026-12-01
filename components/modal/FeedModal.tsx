import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  TextInput,
  View,
  useColorScheme,
  useWindowDimensions,
} from 'react-native'
import { NouText } from '../NouText'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { clsx, isWeb, nIf } from '@/lib/utils'
import { useValue } from '@legendapp/state/react'
import { FeedItem } from '../feed/FeedItem'
import { feeds$ } from '@/states/feeds'
import { ui$ } from '@/states/ui'
import { BaseModal } from './BaseModal'
import { GlassSurface } from '@/components/glass/GlassSurface'
import { folders$ } from '@/states/folders'
import { sortBy } from 'es-toolkit'
import { bookmarks$ } from '@/states/bookmarks'
import { settings$ } from '@/states/settings'
import { t } from 'i18next'
import { getPageType } from '@/lib/page'
import {
  ALL_FEED_FILTER_KEY,
  buildFeedManagementItems,
  filterFeedManagementItems,
  makeChannelFeedFilterKey,
  makeFolderFeedFilterKey,
  parseFeedFilterKey,
  type FeedManageOrder,
  type FeedManageSort,
  type FeedManagementItem,
} from '@/lib/feed-management'
import { FeedManageItem } from '../feed/FeedManageItem'
import MaterialIcons, { type MaterialIconsIconName } from '@react-native-vector-icons/material-icons'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import { gray } from '@radix-ui/colors'
import { refreshChannelFeed } from '@/lib/feeder'
import { isPostUrl } from '@/lib/feed-posts'
import { showToast } from '@/lib/toast'
import { useTwColor } from '@/lib/theme'

const MENU_TOP = 68

interface FeedFilterOption {
  key: string
  name: string
  icon: MaterialIconsIconName
  thumbnail?: string
}

interface FeedMenuItem {
  key: string
  label: string
  icon: MaterialIconsIconName
  thumbnail?: string
  selected?: boolean
  onPress: () => void
}

interface FeedEmptyStateAction {
  key: string
  label: string
  onPress: () => void
  icon?: MaterialIconsIconName
  loading?: boolean
  disabled?: boolean
  tone?: 'default' | 'accent'
}

export const FeedContent: React.FC<{ showClose?: boolean; onClose?: () => void; maxContentWidth?: number }> = ({
  showClose = false,
  onClose = () => undefined,
  maxContentWidth,
}) => {
  const tw = useTwColor()
  const folders = useValue(folders$.folders)
  const bookmarks = useValue(bookmarks$.bookmarks)
  const feedState = useValue(feeds$.feeds)
  const feedItems = useValue(feeds$.bookmarks)
  const hideShorts = useValue(settings$.hideShorts)
  const showPosts = useValue(settings$.feedPosts)
  const bookmarkModalBookmark = useValue(ui$.bookmarkModalBookmark)
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const iconColor = isDark ? 'white' : tw('gray-900')

  const [modeIndex, setModeIndex] = useState(0)
  const [filterKey, setFilterKey] = useState(ALL_FEED_FILTER_KEY)
  const [sortIndex, setSortIndex] = useState(0)
  const [order, setOrder] = useState<FeedManageOrder>('desc')
  const [activeMenu, setActiveMenu] = useState<'folder' | 'sort'>()
  const [filterMenuQuery, setFilterMenuQuery] = useState('')
  const [isRefreshingCurrentChannel, setIsRefreshingCurrentChannel] = useState(false)

  const mode = modeIndex === 0 ? 'updates' : 'manage'
  const sort: FeedManageSort = sortIndex === 0 ? 'lastVideo' : 'frequency'

  // Rows are memoised on their props, so these have to keep one identity across
  // renders or the memo compares two fresh closures and gives up.
  const handlePressChannel = useCallback((channel: { id: string }) => {
    setFilterKey(makeChannelFeedFilterKey(channel.id))
  }, [])

  const handleOpenFeed = useCallback((item: FeedManagementItem) => {
    ui$.bookmarkModalBookmark.set(item.channel)
    ui$.bookmarkModalMode.set('feed')
  }, [])

  // Read on close, not on open, so the badge and the list say the same thing
  // while the sheet is up and the count clears once it has been looked at.
  useEffect(() => () => feeds$.markSeen(), [])

  useEffect(() => {
    if (isWeb) {
      return
    }

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (bookmarkModalBookmark) {
        ui$.bookmarkModalBookmark.set(undefined)
        ui$.bookmarkModalMode.set('default')
        return true
      }
      if (activeMenu) {
        setActiveMenu(undefined)
        return true
      }
      if (mode === 'manage') {
        setModeIndex(0)
        return true
      }
      onClose()
      return true
    })

    return () => subscription.remove()
  }, [activeMenu, bookmarkModalBookmark, mode, onClose])

  const seenAt = useValue(feeds$.seenAt)

  // The sheet is a derived view of the library: every saved channel, every feed
  // item, the folder tree. Building it inline meant a fresh pass over all of them
  // on every render -- including a url parse per item -- so typing in the filter
  // box paid the whole cost per keystroke. It is built when an input moves.
  const {
    savedChannelBookmarks,
    filterOptions,
    parsedFilter,
    channelMap,
    effectiveFilterKey,
    managementItems,
    visibleManagementItems,
    unreadShown,
    visibleFeedItems,
    currentFilterIcon,
    currentFilterLabel,
    currentFilterThumbnail,
    currentOrderLabel,
    currentChannelBookmark,
  } = useMemo(() => {
    const savedChannelBookmarks = bookmarks.filter((bookmark) => {
      const pageType = getPageType(bookmark.url)
      return !bookmark.json.deleted && pageType?.home === 'yt' && pageType.type === 'channel'
    })

    const folderFilterOptions: FeedFilterOption[] = [
      { key: ALL_FEED_FILTER_KEY, name: t('feeds.allFolders'), icon: 'view-list' },
      { key: makeFolderFeedFilterKey(''), name: t('modals.noFolder'), icon: 'folder-open' },
      ...sortBy(
        folders.filter((x) => !x.json.deleted && x.json.tab === 'channel'),
        ['name'],
      ).map((folder) => ({ key: makeFolderFeedFilterKey(folder.id), name: folder.name, icon: 'folder-open' as const })),
    ]
    const channelFilterOptions: FeedFilterOption[] = [
      ...sortBy(savedChannelBookmarks, ['title']).map((channel) => ({
        key: makeChannelFeedFilterKey(channel.id),
        name: channel.title,
        icon: 'rss-feed' as const,
        thumbnail: channel.json.thumbnail,
      })),
    ]
    const filterOptions = mode === 'manage' ? folderFilterOptions : folderFilterOptions.concat(channelFilterOptions)
    // A channel can lose its bookmark while it is the active filter. Deriving the key
    // means the list never paints a filter that no longer exists, and the filter is
    // remembered if the channel comes back -- an effect that reset the state lost it.
    const hasFilterOption = filterOptions.some((option) => option.key === filterKey)
    const effectiveFilterKey = hasFilterOption ? filterKey : ALL_FEED_FILTER_KEY
    const parsedFilter = parseFeedFilterKey(effectiveFilterKey)

    const subscribedChannelIds = new Set(feedState.map((feed) => feed.id))

    const channelBookmarks = savedChannelBookmarks.filter((bookmark) => {
      return !!bookmark.json.id && subscribedChannelIds.has(bookmark.json.id)
    })

    const channelMap = new Map<string, (typeof channelBookmarks)[number]>()
    for (const channel of channelBookmarks) {
      if (channel.json.id) {
        channelMap.set(channel.json.id, channel)
      }
    }
    const managementItems = buildFeedManagementItems({
      channels: channelBookmarks,
      // Last video and upload frequency are about videos only.
      feedBookmarks: feedItems.filter((bookmark) => !isPostUrl(bookmark.url)),
      folders,
      seenAt: seenAt ? new Date(seenAt) : null,
      // ...but "new since you last looked" has to count the same posts the badge
      // in the header counts, or the sum of these rows will not add up.
      unreadBookmarks: feedItems,
    })

    const visibleManagementItems = filterFeedManagementItems({
      items: managementItems,
      search: '',
      filterKey: effectiveFilterKey,
      sort,
      order,
    })

    // Counted over what this list is about to draw, so the bar cannot claim more
    // than the screen can show.
    const unreadShown = seenAt ? feedItems.filter((bookmark) => bookmark.created_at.valueOf() > seenAt).length : 0

    const visibleFeedItems = feedItems.filter((bookmark) => {
      const channel = bookmark.json.id ? channelMap.get(bookmark.json.id) : undefined
      if (!channel) {
        return false
      }

      if (hideShorts && getPageType(bookmark.url)?.type === 'shorts') {
        return false
      }

      if (!showPosts && isPostUrl(bookmark.url)) {
        return false
      }

      if (parsedFilter.kind === 'all') {
        return true
      }

      if (parsedFilter.kind === 'folder') {
        return (channel.json.folder || '') === parsedFilter.id
      }

      return channel.id === parsedFilter.id
    })

    const currentFilter = filterOptions.find((option) => option.key === effectiveFilterKey)
    return {
      savedChannelBookmarks,
      folderFilterOptions,
      channelFilterOptions,
      filterOptions,
      parsedFilter,
      channelBookmarks,
      channelMap,
      hasFilterOption,
      effectiveFilterKey,
      managementItems,
      visibleManagementItems,
      unreadShown,
      visibleFeedItems,
      currentFilter,
      currentFilterIcon: currentFilter?.icon || 'view-list',
      currentFilterLabel: currentFilter?.name || t('feeds.allFolders'),
      currentFilterThumbnail: currentFilter?.thumbnail,
      currentOrderLabel: sort === 'lastVideo' ? t('feeds.sortLastVideo') : t('feeds.sortFrequency'),
      currentChannelBookmark:
        parsedFilter.kind === 'channel'
          ? savedChannelBookmarks.find((bookmark) => bookmark.id === parsedFilter.id)
          : undefined,
    }
  }, [bookmarks, folders, feedState, feedItems, seenAt, filterKey, mode, sort, order, hideShorts, showPosts])

  // Opening a menu starts its search box empty. Resetting from an effect did the same
  // thing a render later, and only ever for the folder menu.
  const toggleMenu = useCallback((menu: 'folder' | 'sort') => {
    setFilterMenuQuery('')
    setActiveMenu((value) => (value === menu ? undefined : menu))
  }, [])

  const handleRefreshCurrentChannel = async () => {
    if (!currentChannelBookmark || isRefreshingCurrentChannel) {
      return
    }

    setIsRefreshingCurrentChannel(true)
    try {
      const result = await refreshChannelFeed(currentChannelBookmark.id)
      if (result === 'success') {
        showToast(t('feeds.fetchToastSuccess'))
      } else if (result === 'already-running') {
        showToast(t('feeds.fetchToastRunning'))
      } else if (result === 'not-found') {
        showToast(t('feeds.fetchToastNotFound'))
      } else {
        showToast(t('feeds.fetchToastError'))
      }
    } finally {
      setIsRefreshingCurrentChannel(false)
    }
  }

  const updatesEmptyState = !savedChannelBookmarks.length
    ? {
        icon: 'rss-feed',
        title: t('feeds.emptyTitleNoChannels'),
        body: t('feeds.emptyBodyNoChannels'),
        actions: [] as FeedEmptyStateAction[],
      }
    : parsedFilter.kind === 'folder'
      ? {
          icon: 'folder-open',
          title: t('feeds.emptyTitleFolder', { folder: currentFilterLabel }),
          body: t('feeds.emptyBodyFiltered'),
          actions: [
            {
              key: 'allFolders',
              label: t('feeds.emptyActionAllFolders'),
              onPress: () => setFilterKey(ALL_FEED_FILTER_KEY),
            },
          ] as FeedEmptyStateAction[],
        }
      : parsedFilter.kind === 'channel'
        ? {
            icon: 'rss-feed',
            title: t('feeds.emptyTitleChannel', { channel: currentFilterLabel }),
            body: t('feeds.emptyBodyFiltered'),
            actions: [
              ...(currentChannelBookmark
                ? ([
                    {
                      key: 'refresh',
                      label: t('feeds.emptyActionFetchNow'),
                      onPress: () => {
                        void handleRefreshCurrentChannel()
                      },
                      icon: 'refresh',
                      loading: isRefreshingCurrentChannel,
                      disabled: isRefreshingCurrentChannel,
                      tone: 'accent',
                    },
                  ] satisfies FeedEmptyStateAction[])
                : []),
              {
                key: 'allFolders',
                label: t('feeds.emptyActionAllFolders'),
                onPress: () => setFilterKey(ALL_FEED_FILTER_KEY),
              },
            ] as FeedEmptyStateAction[],
          }
        : {
            icon: 'hourglass-empty',
            title: t('feeds.emptyTitleWaiting'),
            body: t('feeds.emptyBodyWaiting'),
            actions: [] as FeedEmptyStateAction[],
          }

  const renderFilterAvatar = (
    option: Pick<FeedFilterOption, 'icon' | 'thumbnail'> | Pick<FeedMenuItem, 'icon' | 'thumbnail'>,
  ) => {
    if (option.thumbnail) {
      return <Image source={option.thumbnail} contentFit="cover" style={{ width: 18, height: 18, borderRadius: 9 }} />
    }

    return <MaterialIcons name={option.icon} color={iconColor} size={16} />
  }

  const menuItems: FeedMenuItem[] =
    activeMenu === 'folder'
      ? filterOptions.map((option) => ({
          key: option.key,
          label: option.name,
          icon: option.icon,
          thumbnail: option.thumbnail,
          selected: option.key === effectiveFilterKey,
          onPress: () => {
            setFilterKey(option.key)
            setActiveMenu(undefined)
          },
        }))
      : [
          {
            key: 'lastVideoDesc',
            label: t('feeds.lastVideoNewest'),
            icon: 'south',
            selected: sortIndex === 0 && order === 'desc',
            onPress: () => {
              setSortIndex(0)
              setOrder('desc')
              setActiveMenu(undefined)
            },
          },
          {
            key: 'lastVideoAsc',
            label: t('feeds.lastVideoOldest'),
            icon: 'north',
            selected: sortIndex === 0 && order === 'asc',
            onPress: () => {
              setSortIndex(0)
              setOrder('asc')
              setActiveMenu(undefined)
            },
          },
          {
            key: 'frequencyDesc',
            label: t('feeds.frequencyHighest'),
            icon: 'trending-down',
            selected: sortIndex === 1 && order === 'desc',
            onPress: () => {
              setSortIndex(1)
              setOrder('desc')
              setActiveMenu(undefined)
            },
          },
          {
            key: 'frequencyAsc',
            label: t('feeds.frequencyLowest'),
            icon: 'trending-up',
            selected: sortIndex === 1 && order === 'asc',
            onPress: () => {
              setSortIndex(1)
              setOrder('asc')
              setActiveMenu(undefined)
            },
          },
        ]

  const shouldShowFilterInput = activeMenu === 'folder'
  const normalizedFilterMenuQuery = filterMenuQuery.trim().toLocaleLowerCase()
  const visibleMenuItems =
    activeMenu === 'folder' && normalizedFilterMenuQuery
      ? menuItems.filter(
          (item) =>
            item.key === ALL_FEED_FILTER_KEY || item.label.toLocaleLowerCase().includes(normalizedFilterMenuQuery),
        )
      : menuItems

  const content = (
    <View className="flex-1">
      <View className="px-3 py-3">
        <View className="flex-row items-center gap-2">
          {nIf(
            mode === 'manage' || showClose,
            <Pressable
              onPress={mode === 'manage' ? () => setModeIndex(0) : onClose}
              className="h-11 w-11 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-900"
            >
              <MaterialIcons name={mode === 'manage' ? 'arrow-back' : 'close'} color={iconColor} size={22} />
            </Pressable>,
          )}
          <NouText className="flex-1 text-lg font-semibold">{t('modals.feeds')}</NouText>
          <Pressable
            onPress={() => toggleMenu('folder')}
            className="max-w-[150px] flex-row items-center gap-2 rounded-full bg-zinc-200 dark:bg-zinc-900 px-3 py-2"
          >
            {renderFilterAvatar({ icon: currentFilterIcon, thumbnail: currentFilterThumbnail })}
            <NouText className="flex-1 text-sm" numberOfLines={1}>
              {currentFilterLabel}
            </NouText>
            <MaterialIcons name="arrow-drop-down" color={iconColor} size={18} />
          </Pressable>
          {mode === 'manage' ? (
            <Pressable
              onPress={() => toggleMenu('sort')}
              className="max-w-[110px] flex-row items-center gap-2 rounded-full bg-zinc-200 dark:bg-zinc-900 px-3 py-2"
            >
              <MaterialIcons name="swap-vert" color={iconColor} size={16} />
              <NouText className="flex-1 text-sm" numberOfLines={1}>
                {currentOrderLabel}
              </NouText>
              <MaterialIcons name="arrow-drop-down" color={iconColor} size={18} />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => setModeIndex(1)}
              className="h-11 w-11 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-900"
            >
              <MaterialIcons name="settings" color={iconColor} size={20} />
            </Pressable>
          )}
        </View>
      </View>

      {mode === 'updates' ? (
        <FlatList
          className="flex-1 pt-3"
          contentContainerStyle={{ width: '100%', maxWidth: maxContentWidth, alignSelf: 'center' }}
          ListHeaderComponent={
            /* The badge says there is something new; the sheet never said which
               videos it meant or let you declare them read. */
            unreadShown > 0 ? (
              <View className="mx-3 mb-2 flex-row items-center justify-between rounded-2xl bg-zinc-200 px-3 py-2 dark:bg-zinc-900">
                <View className="flex-row items-center gap-2">
                  <MaterialIcons name="fiber-new" color={iconColor} size={16} />
                  <NouText className="text-sm">{t('feeds.newSince', { count: unreadShown })}</NouText>
                </View>
                <Pressable onPress={() => feeds$.markSeen()} className="rounded-full bg-accent-600 px-3 py-1">
                  <NouText className="text-xs font-semibold text-white">{t('feeds.markAllRead')}</NouText>
                </Pressable>
              </View>
            ) : undefined
          }
          data={visibleFeedItems}
          keyExtractor={(item, index) => item.url + index}
          renderItem={({ item }) => (
            <FeedItem
              bookmark={item}
              channel={item.json.id ? channelMap.get(item.json.id) : undefined}
              onPressChannel={handlePressChannel}
            />
          )}
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={true}
          ListEmptyComponent={
            <View className="px-6 py-12">
              <View className="items-center rounded-3xl bg-white dark:bg-zinc-900 px-5 py-8">
                <View className="mb-4 h-14 w-14 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-800">
                  <MaterialIcons
                    name={updatesEmptyState.icon as any}
                    color={updatesEmptyState.icon === 'rss-feed' ? '#f97316' : iconColor}
                    size={24}
                  />
                </View>
                <NouText className="text-center text-base font-semibold">{updatesEmptyState.title}</NouText>
                <NouText className="mt-2 text-center text-sm leading-6 text-zinc-600 dark:text-zinc-400">
                  {updatesEmptyState.body}
                </NouText>
                {updatesEmptyState.actions.length ? (
                  <View className="mt-5 flex-row flex-wrap items-center justify-center gap-2">
                    {updatesEmptyState.actions.map((action) => (
                      <Pressable
                        key={action.key}
                        onPress={action.onPress}
                        disabled={action.disabled}
                        className={clsx(
                          'rounded-full border px-4 py-2',
                          action.tone === 'accent'
                            ? 'border-indigo-500/40 bg-indigo-500/10'
                            : 'border-zinc-300 dark:border-zinc-700 bg-zinc-200 dark:bg-zinc-800',
                          action.disabled && 'opacity-60',
                        )}
                      >
                        <View className="flex-row items-center gap-2">
                          {action.loading ? (
                            <ActivityIndicator
                              color={action.tone === 'accent' ? tw('indigo-300') : iconColor}
                              size="small"
                            />
                          ) : action.icon ? (
                            <MaterialIcons
                              name={action.icon}
                              color={action.tone === 'accent' ? tw('indigo-300') : iconColor}
                              size={16}
                            />
                          ) : null}
                          <NouText className={clsx('text-sm', action.tone === 'accent' && 'text-indigo-200')}>
                            {action.label}
                          </NouText>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            </View>
          }
        />
      ) : (
        <FlatList
          className="flex-1 pt-3"
          contentContainerStyle={{ width: '100%', maxWidth: maxContentWidth, alignSelf: 'center' }}
          data={visibleManagementItems}
          keyExtractor={(item) => item.channel.id}
          initialNumToRender={12}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews={true}
          renderItem={({ item, index }) => (
            <FeedManageItem
              item={item}
              isFirst={index === 0}
              isLast={index === visibleManagementItems.length - 1}
              onPress={handleOpenFeed}
            />
          )}
          ListEmptyComponent={
            <View className="px-6 py-12">
              <NouText className="text-center text-zinc-600 dark:text-zinc-400">
                {managementItems.length && parsedFilter.kind !== 'all'
                  ? t('feeds.manageNoResults')
                  : t('feeds.manageEmpty')}
              </NouText>
            </View>
          }
        />
      )}

      {activeMenu ? (
        <View className="absolute inset-0 z-20">
          <Pressable className="absolute inset-0" onPress={() => setActiveMenu(undefined)} />
          {activeMenu === 'folder' ? (
            <View
              className={
                isWeb
                  ? 'absolute right-3 top-[68px] w-[320px] overflow-hidden rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900'
                  : 'absolute right-3 top-[68px] w-[320px] overflow-hidden rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900'
              }
              style={{ top: MENU_TOP, maxHeight: 420 }}
            >
              {shouldShowFilterInput ? (
                <View className="border-b-2 border-zinc-100 dark:border-zinc-950 px-3 py-3">
                  <TextInput
                    value={filterMenuQuery}
                    onChangeText={setFilterMenuQuery}
                    placeholder={t('feeds.filterDropdownPlaceholder')}
                    placeholderTextColor={gray.gray11}
                    className="rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-950 px-3 py-2 text-zinc-900 dark:text-white"
                  />
                </View>
              ) : null}
              <FlatList
                data={visibleMenuItems}
                keyExtractor={(item) => item.key}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item, index }) => (
                  <Pressable
                    onPress={item.onPress}
                    className={
                      index < visibleMenuItems.length - 1
                        ? 'border-b-2 border-zinc-100 dark:border-zinc-950 px-4 py-3 active:bg-zinc-200 dark:active:bg-zinc-800'
                        : 'px-4 py-3 active:bg-zinc-200 dark:active:bg-zinc-800'
                    }
                  >
                    <View className="flex-row items-center gap-3">
                      {renderFilterAvatar(item)}
                      <NouText className="flex-1">{item.label}</NouText>
                      {item.selected ? (
                        <MaterialIcons name="check" color={iconColor} size={16} />
                      ) : (
                        <View className="w-4" />
                      )}
                    </View>
                  </Pressable>
                )}
                ListEmptyComponent={
                  <View className="px-4 py-6">
                    <NouText className="text-center text-zinc-600 dark:text-zinc-400">
                      {t('feeds.filterDropdownEmpty')}
                    </NouText>
                  </View>
                }
              />
            </View>
          ) : (
            <View
              className={
                isWeb
                  ? 'absolute right-3 top-[68px] w-[280px] overflow-hidden rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900'
                  : 'absolute right-3 top-[68px] w-[280px] overflow-hidden rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-900'
              }
              style={{ top: MENU_TOP }}
            >
              {visibleMenuItems.map((item, index) => (
                <Pressable
                  key={item.key}
                  onPress={item.onPress}
                  className={
                    index < visibleMenuItems.length - 1
                      ? 'border-b-2 border-zinc-100 dark:border-zinc-950 px-4 py-3 active:bg-zinc-200 dark:active:bg-zinc-800'
                      : 'px-4 py-3 active:bg-zinc-200 dark:active:bg-zinc-800'
                  }
                >
                  <View className="flex-row items-center gap-3">
                    <MaterialIcons name={item.icon as any} color={iconColor} size={16} />
                    <NouText className="flex-1">{item.label}</NouText>
                    {item.selected ? (
                      <MaterialIcons name="check" color={iconColor} size={16} />
                    ) : (
                      <View className="w-4" />
                    )}
                  </View>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      ) : null}
    </View>
  )

  return content
}

export const FeedModal = () => {
  const feedModalOpen = useValue(ui$.feedModalOpen)
  const { width } = useWindowDimensions()
  const isNarrowNative = !isWeb && width < 768
  const onClose = () => ui$.feedModalOpen.set(false)

  return nIf(
    feedModalOpen,
    isNarrowNative ? (
      <View className="absolute inset-0 z-10">
        <GlassSurface className="absolute inset-0" />
        <SafeAreaView className="flex-1" edges={['top']}>
          <FeedContent showClose onClose={onClose} />
        </SafeAreaView>
      </View>
    ) : (
      <BaseModal onClose={onClose} className="bg-transparent">
        <FeedContent showClose onClose={onClose} />
      </BaseModal>
    ),
  )
}
