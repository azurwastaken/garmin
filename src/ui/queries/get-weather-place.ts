import { UiRpc } from 'effect/ui'

import { WebRpcs } from '../../api/rpcs.ts'
import { Api } from '../rpc.ts'

import { WeatherTag } from './tags.ts'

// Where the run's weather is asked for; null: off. The settings alone read it
export class GetWeatherPlace extends UiRpc.QueryService<GetWeatherPlace>()(
  'weather/GetWeatherPlace',
  {
    group: WebRpcs,
    client: Api,
    tag: 'WeatherPlace',
    staleTime: '1 minute',
    tags: [WeatherTag],
  }
) {}
